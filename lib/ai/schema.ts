/**
 * 模型输出的格式检查器（Tier 1 · 第 3 步）
 *
 * 作用：把大模型返回的一段文字，检查成「符合 lib/types.ts 定义的结构」。
 * 只要有一处不合格，就整体判为不合格，页面会保留规则版结果，不会白屏。
 */

import type {
    DiagnosisFinding,
    DiagnosisMetric,
    DiagnosisResult,
    DiagnosisRisk,
    FindingCategory,
  } from "@/lib/types";
import { FINDING_CATEGORIES } from "@/lib/types";
import { METRIC_KEYS } from "@/lib/engine/metrics";
import type { MetricKey } from "@/lib/types";
  
  /** 检查结果：要么通过并给出干净数据，要么不通过并列出所有问题 */
  export type ValidationResult =
    | {
        ok: true;
        value: DiagnosisResult;
        /** 可选增强字段的缺省记录（不影响通过与否），供评测统计用 */
        optionalMissing: string[];
      }
    | { ok: false; errors: string[] };

  /**
   * 可选增强字段的缺省记录。
   *
   * ⚠ 必须用「调用内传参」而不是模块级变量：
   *   validateDiagnosis 是服务端函数，同一个 Node 进程会并发处理多个请求，
   *   模块级数组会被两个请求互相覆盖/串味。
   *   这个函数只在 validateDiagnosis 内部被同步调用一次，所以用参数收集是安全的。
   */
  function noteOptionalIssue(bucket: string[], path: string, index: number, field: string) {
    bucket.push(`${path}[${index}].${field}`);
  }
  
  const TONES = ["good", "warn", "bad", "neutral"];
  const SEVERITIES = ["high", "medium", "low"];
  
  /* ---------- 下面这一小段是「判断某个值是不是我要的类型」的工具 ---------- */
  
  function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }
  
  function isFilledString(v: unknown): v is string {
    return typeof v === "string" && v.trim().length > 0;
  }
  
  function trimmed(v: unknown): string {
    return typeof v === "string" ? v.trim() : "";
  }
  
  /* ---------- 逐块检查 ---------- */
  
  function checkMetrics(v: unknown, errors: string[]): DiagnosisMetric[] {
    if (!Array.isArray(v) || v.length === 0) {
      errors.push("metrics 必须是非空数组");
      return [];
    }
    return v.map((item, i) => {
      if (!isObject(item)) {
        errors.push(`metrics[${i}] 不是对象`);
        return { label: "", value: "", hint: "", tone: "neutral" as const };
      }
      if (!isFilledString(item.label)) errors.push(`metrics[${i}].label 缺失或为空`);
      if (!isFilledString(item.value)) errors.push(`metrics[${i}].value 缺失或为空`);
      if (!isFilledString(item.hint)) errors.push(`metrics[${i}].hint 缺失或为空`);
      if (!TONES.includes(item.tone as string)) {
        errors.push(`metrics[${i}].tone 必须是 good/warn/bad/neutral 之一，实际是 ${String(item.tone)}`);
      }
      return {
        label: trimmed(item.label),
        value: trimmed(item.value),
        hint: trimmed(item.hint),
        tone: (TONES.includes(item.tone as string) ? item.tone : "neutral") as DiagnosisMetric["tone"],
      };
    });
  }
  
  /** 卡片摘要的最大长度。超了不判失败，直接截断 —— 见 checkFindings 的注释 */
  const SUMMARY_MAX = 40;

  function checkCategory(v: unknown): FindingCategory | undefined {
    return typeof v === "string" && (FINDING_CATEGORIES as string[]).includes(v)
      ? (v as FindingCategory)
      : undefined;
  }

  function checkMetricKey(v: unknown): MetricKey | undefined {
    return typeof v === "string" && (METRIC_KEYS as readonly string[]).includes(v)
      ? (v as MetricKey)
      : undefined;
  }

  function checkFindings(
    v: unknown,
    path: string,
    errors: string[],
    optionalMissing: string[],
  ): DiagnosisFinding[] {
    if (!Array.isArray(v)) {
      errors.push(`${path} 必须是数组`);
      return [];
    }
    return v.map((item, i) => {
      if (!isObject(item)) {
        errors.push(`${path}[${i}] 不是对象`);
        return {
          id: "", title: "", detail: "", evidence: "",
          severity: "medium" as const, sourceIds: [],
        };
      }
      if (!isFilledString(item.id)) errors.push(`${path}[${i}].id 缺失`);
      if (!isFilledString(item.title)) errors.push(`${path}[${i}].title 缺失`);
      if (!isFilledString(item.detail)) errors.push(`${path}[${i}].detail 缺失`);
      if (!isFilledString(item.evidence)) errors.push(`${path}[${i}].evidence 缺失`);
      if (!SEVERITIES.includes(item.severity as string)) {
        errors.push(`${path}[${i}].severity 必须是 high/medium/low`);
      }
      if (!Array.isArray(item.sourceIds)) {
        errors.push(`${path}[${i}].sourceIds 必须是数组`);
      }

      /**
       * summary / category / metricKey 的缺省不算错误（规则版老数据也没有），
       * 但会在下面 if 里调 noteOptionalIssue 记一条，供评测脚本统计「模型漏填率」。
       * 不写进 errors，是为了不让整份报告因为少一个标签就退回规则版。
       */
      if (!isFilledString(item.summary)) noteOptionalIssue(optionalMissing, path, i, "summary");
      if (checkCategory(item.category) === undefined)
        noteOptionalIssue(optionalMissing, path, i, "category");
      if (checkMetricKey(item.metricKey) === undefined)
        noteOptionalIssue(optionalMissing, path, i, "metricKey");

      /**
       * 下面三个字段是「可选增强」，校验策略和上面不同：
       *   写错不判整份失败，只丢掉这个字段，让展示层走兜底。
       * 原因：category / metricKey 出范围的后果只是「卡片少一个小标签」，
       *   而判整份失败会让商户拿不到任何模型版报告 —— 代价完全不对等。
       */
      const category = checkCategory(item.category);
      const metricKey = checkMetricKey(item.metricKey);

      /* 摘要超长就截断到句读处，不丢整条结论 */
      let summary: string | undefined;
      if (isFilledString(item.summary)) {
        const raw = item.summary.trim();
        if (raw.length <= SUMMARY_MAX) {
          summary = raw;
        } else {
          const head = raw.slice(0, SUMMARY_MAX);
          const cut = Math.max(head.lastIndexOf("。"), head.lastIndexOf("；"), head.lastIndexOf("，"));
          summary = cut > SUMMARY_MAX * 0.5 ? head.slice(0, cut + 1) : `${head}…`;
        }
      }

      return {
        id: trimmed(item.id),
        title: trimmed(item.title),
        detail: trimmed(item.detail),
        evidence: trimmed(item.evidence),
        severity: (SEVERITIES.includes(item.severity as string)
          ? item.severity
          : "medium") as DiagnosisFinding["severity"],
        sourceIds: Array.isArray(item.sourceIds)
          ? item.sourceIds.filter((x): x is string => typeof x === "string")
          : [],
        ...(summary ? { summary } : {}),
        ...(category ? { category } : {}),
        ...(metricKey ? { metricKey } : {}),
      };
    });
  }
  
  function checkRisks(v: unknown, errors: string[]): DiagnosisRisk[] {
    if (!Array.isArray(v)) {
      errors.push("risks 必须是数组");
      return [];
    }
    return v.map((item, i) => {
      if (!isObject(item)) {
        errors.push(`risks[${i}] 不是对象`);
        return { id: "", title: "", detail: "", sourceIds: [] };
      }
      if (!isFilledString(item.id)) errors.push(`risks[${i}].id 缺失`);
      if (!isFilledString(item.title)) errors.push(`risks[${i}].title 缺失`);
      if (!isFilledString(item.detail)) errors.push(`risks[${i}].detail 缺失`);
      if (!Array.isArray(item.sourceIds)) errors.push(`risks[${i}].sourceIds 必须是数组`);
      return {
        id: trimmed(item.id),
        title: trimmed(item.title),
        detail: trimmed(item.detail),
        sourceIds: Array.isArray(item.sourceIds)
          ? item.sourceIds.filter((x): x is string => typeof x === "string")
          : [],
      };
    });
  }
  
  function checkStringList(v: unknown, path: string, errors: string[]): string[] {
    if (!Array.isArray(v)) {
      errors.push(`${path} 必须是数组`);
      return [];
    }
    return v.filter((x): x is string => typeof x === "string").map((s) => s.trim());
  }
  
  /* ---------- 对外的唯一入口 ---------- */
  
  export function validateDiagnosis(
    raw: unknown,
    allowedSourceIds: string[],
  ): ValidationResult {
    const errors: string[] = [];
    /* 本次校验的可选字段缺省记录（调用内变量，不受并发影响） */
    const optionalMissing: string[] = [];
  
    if (!isObject(raw)) {
      return { ok: false, errors: ["模型返回的不是一个 JSON 对象"] };
    }
  
    if (!isFilledString(raw.headline)) errors.push("headline 缺失或为空");
  
    const metrics = checkMetrics(raw.metrics, errors);
    const summary = checkStringList(raw.summary, "summary", errors);
    const problems = checkFindings(raw.problems, "problems", errors, optionalMissing);
    const opportunities = checkFindings(raw.opportunities, "opportunities", errors, optionalMissing);
    const risks = checkRisks(raw.risks, errors);
    const dataGaps = checkStringList(raw.dataGaps, "dataGaps", errors);
  
    /* 关键一步：模型引用的来源必须在我们允许的清单里，防止它编造来源 */
    const allFindings = [...problems, ...opportunities];
    for (const f of allFindings) {
      for (const sid of f.sourceIds) {
        if (!allowedSourceIds.includes(sid)) {
          errors.push(`${f.id || "某条结论"} 引用了不存在的来源 "${sid}"（模型编造来源）`);
        }
      }
    }
    for (const r of risks) {
      for (const sid of r.sourceIds) {
        if (!allowedSourceIds.includes(sid)) {
          errors.push(`${r.id || "某条风险"} 引用了不存在的来源 "${sid}"（模型编造来源）`);
        }
      }
    }
  
    if (errors.length > 0) return { ok: false, errors };
  
    return {
      ok: true,
      value: { headline: trimmed(raw.headline), metrics, summary, problems, opportunities, risks, dataGaps },
      optionalMissing: [...optionalMissing],
    };
  }