/**
 * 结论字段推导引擎（B2 方案）
 *
 * 【这个文件为什么存在】
 * 模型版（单次模型 / Agent）返回的结论只有 title / detail / evidence 三个文本字段，
 * 没有「分类标签」和「该配哪个指标」。原来展示层靠 finding.id 硬编码映射，
 * 模型版 id 是 p1/o1 查不到，于是标签退化成「诊断结论」、主数字整块消失。
 *
 * 【为什么放 lib/engine 而不是放组件里】
 * summary-grid.tsx 自己写着一条红线：
 *   「引擎没提供，硬凑一个等于在 UI 层伪造业务结论」。
 * 从文字里推分类、推指标，本质是「补数据」，不是「取数」。
 * 放引擎层有两个实际好处：
 *   1) 展示层继续只做渲染，不承担判断责任；
 *   2) 这里能被 scripts/test-derive-finding.cjs 单测覆盖，组件里不行。
 *
 * 【和「让模型自己填字段」的区别】
 * 模型填是「再问一次模型」，同一条结论今天配 A 明天配 B，且需要重跑评测。
 * 这里是纯函数：同样输入永远同样输出，可以写断言、可以回归。
 *
 * 【最重要的一条设计原则：宁可留空，不许配错】
 * 指标配错比不配更糟 —— 卡片上出现「45% 核销率 / 建议投本地推」，
 * 商户会读成「因为核销率 45% 才该投本地推」，而两者毫无关系，这是伪造因果。
 * 所以指标推导用「严格模式」：只有标题里直接出现指标名才配，其余一律留空。
 */

import type { DiagnosisFinding, FindingCategory, MetricKey } from "@/lib/types";

/** 推导只需要这三个文本字段，不要求传完整 DiagnosisFinding */
export type FindingText = Pick<DiagnosisFinding, "title" | "detail" | "evidence">;

/* ============================================================
   一、分类推导（关键词打分）
   ============================================================ */

/**
 * 分类关键词表。
 * 权重是「这个词在多大程度上专指这一类」，不是拍脑袋：
 *   - 5 分：只有这类结论才会用的词（核销率、本地推、团购卡）
 *   - 3 分：强相关但别的类也可能出现（达人、套餐）
 *   - 1-2 分：弱信号，只在没有更强证据时起作用（流失、集中）
 */
const CATEGORY_RULES: { category: FindingCategory; words: [string, number][] }[] = [
  {
    category: "到店转化",
    words: [
      ["核销率", 5],
      ["未核销", 4],
      ["到店核销", 5],
      ["核销", 3],
      ["成交未到店", 4],
      ["到店难", 3],
    ],
  },
  {
    category: "复购",
    words: [
      ["复购率", 5],
      ["复购", 3],
      ["二次触达", 4],
      ["老客", 2],
      ["回头客", 3],
      ["首月触达", 4],
    ],
  },
  {
    category: "直播承接",
    words: [
      ["直播", 5],
      ["开播", 4],
      ["档期", 3],
      ["场次", 3],
    ],
  },
  {
    category: "内容产能",
    words: [
      ["每周内容", 5],
      ["内容条数", 5],
      ["内容产能", 5],
      ["自己拍", 4],
      ["自运营", 3],
      ["短视频", 3],
      ["视频", 2],
      ["内容供给", 4],
    ],
  },
  {
    category: "新渠道",
    words: [
      ["本地推", 5],
      ["一点没投", 3],
      ["没投", 2],
      ["从 0", 2],
      ["新渠道", 4],
      ["首次投放", 4],
    ],
  },
  {
    category: "搜索承接",
    words: [
      ["团购卡", 5],
      ["搜索", 4],
      ["关键词", 3],
      ["主动搜索", 4],
    ],
  },
  {
    category: "客单价",
    words: [
      ["客单价", 5],
      ["价格带", 4],
      ["价格锚点", 4],
      ["双人套餐", 3],
      ["套餐档", 3],
    ],
  },
  {
    category: "预算结构",
    words: [
      ["吃掉了", 4],
      ["太集中", 4],
      ["预算结构", 5],
      ["占比", 3],
      ["占全部渠道", 4],
      ["达人", 3],
      ["预算", 2],
      ["渠道投入", 2],
    ],
  },
];

/** 标题的权重倍数。标题是结论的凝练，比正文更可信，所以出现一次顶正文三次 */
const TITLE_WEIGHT = 3;

/** 分类的最低得分。低于这个分数说明没有任何一类能对上，返回 undefined 让展示层兜底 */
const MIN_CATEGORY_SCORE = 5;

function scoreWords(text: string, words: [string, number][]): number {
  return words.reduce((sum, [word, weight]) => (text.includes(word) ? sum + weight : sum), 0);
}

/**
 * 从结论文字推导分类标签。
 *
 * @returns 推导不出时返回 undefined —— 展示层会显示「其他」。
 *          故意不返回「其他」本身，让调用方能区分「推出来了是其他」和「压根没推出来」。
 */
export function deriveCategory(finding: FindingText): FindingCategory | undefined {
  const title = finding.title ?? "";
  const body = `${finding.detail ?? ""} ${finding.evidence ?? ""}`;

  let best: { category: FindingCategory; score: number } | null = null;

  for (const rule of CATEGORY_RULES) {
    const score = scoreWords(title, rule.words) * TITLE_WEIGHT + scoreWords(body, rule.words);
    if (score > 0 && (best === null || score > best.score)) {
      best = { category: rule.category, score };
    }
  }

  if (best === null || best.score < MIN_CATEGORY_SCORE) return undefined;
  return best.category;
}

/* ============================================================
   二、指标推导（严格模式）
   ============================================================ */

/**
 * 指标名 → 它在标题里可能怎么出现。
 *
 * ⚠ 这里只放「指标本身的名字」，不放相关词。
 *   踩过的坑：一开始放了「预算」这个宽泛词，
 *   「达人探店吃掉了 45% 的预算」被配成 monthlyBudget（月预算），
 *   而它真正的主数字是 creatorShare（达人依赖度 45%）。
 *   一个词能和多个结论沾边，就不该用它做映射。
 *
 * ⚠ 也不看 detail 和 evidence，只看 title。
 *   实测：detail 里数字太多（一条结论能提到 5 个不同指标），
 *   拿正文匹配几乎必然配错。标题是唯一能代表「这条结论讲什么」的字段。
 */
const METRIC_TITLE_PATTERNS: { key: MetricKey; words: string[] }[] = [
  /* 核销率：标题里直接点名「核销」 */
  { key: "redemptionRate", words: ["核销率", "未核销", "核销"] },
  /* 复购率 */
  { key: "repeatRate", words: ["复购率", "复购"] },
  /* 达人依赖度：必须是「占比/集中/吃掉预算」这类结构判断，光有「达人」不算 */
  { key: "creatorShare", words: ["达人依赖", "达人占", "吃掉了", "太集中", "预算占比"] },
  /* 目标可行性 */
  { key: "goalFeasibility", words: ["目标可行性", "能不能达成", "目标偏高"] },
  /* 月预算：只认「月预算」三个字，不认单独的「预算」 */
  { key: "monthlyBudget", words: ["月预算"] },
  /* 目标提升 */
  { key: "targetLift", words: ["目标提升", "提升幅度"] },
  /* 毛利率 / 客单价 */
  { key: "grossMarginRate", words: ["毛利率", "客单价", "毛利"] },
];

/**
 * 从结论标题推导「这张卡该配哪个指标」。
 *
 * 严格模式：只在标题里直接出现指标名时返回；否则返回 undefined（卡片不显示数字）。
 *
 * @returns undefined = 这张结论和 7 个指标都没有直接关系，宁可不配。
 */
export function deriveMetricKey(finding: FindingText): MetricKey | undefined {
  const title = finding.title ?? "";
  if (!title) return undefined;

  for (const rule of METRIC_TITLE_PATTERNS) {
    if (rule.words.some((word) => title.includes(word))) return rule.key;
  }
  return undefined;
}

/* ============================================================
   三、摘要推导
   ============================================================ */

/** 卡片摘要的最大长度，与 schema.ts 的 SUMMARY_MAX 保持一致 */
export const SUMMARY_MAX = 40;

/**
 * 从结论正文推导卡片摘要。
 *
 * 取 detail 的第一句（到句号或分号为止）压到 40 字内。
 * 为什么不用 title：title 有时太长（"内容产能与投放结构同时落后同商圈头部"），
 * 有时太短（"核销率 55% 未进入行业前 25%"）—— 短的时候卡片会显得空。
 * detail 的第一句信息密度最合适。
 */
export function deriveSummary(finding: FindingText): string {
  const detail = (finding.detail ?? "").trim();
  const firstSentence = detail.split(/[。；]/)[0]?.trim() ?? "";

  /* 第一句太短（不足 8 字）说明它只是半句话，退回用 title */
  const base = firstSentence.length >= 8 ? firstSentence : (finding.title ?? "").trim();
  if (!base) return "";
  if (base.length <= SUMMARY_MAX) return base;

  const head = base.slice(0, SUMMARY_MAX);
  /* 尽量在逗号处断开，避免切出半个词；切点太靠前（<50%）就用硬截断 */
  const cut = Math.max(head.lastIndexOf("，"), head.lastIndexOf("、"), head.lastIndexOf(" "));
  return cut > SUMMARY_MAX * 0.5 ? head.slice(0, cut) : `${head}…`;
}

/* ============================================================
   四、统一入口
   ============================================================ */

/**
 * 给一组结论补齐可选字段（不覆盖已有值）。
 *
 * 三条规则：
 *   1) 规则版已经手写了 category / metricKey / summary —— 一律保留，不被推导结果覆盖；
 *   2) 模型版若自己填了（将来切到会产这些字段的 prompt），同样保留；
 *   3) 只有缺的才推。所以这个函数对规则版是**幂等的**，加不加都一样。
 *
 * @returns 新数组，不修改入参
 */
export function fillFindingFields<T extends DiagnosisFinding>(findings: T[]): T[] {
  return findings.map((finding) => {
    const patch: Partial<DiagnosisFinding> = {};

    if (!finding.category) {
      const category = deriveCategory(finding);
      if (category) patch.category = category;
    }

    if (!finding.metricKey) {
      const metricKey = deriveMetricKey(finding);
      if (metricKey) patch.metricKey = metricKey;
    }

    if (!finding.summary) {
      const summary = deriveSummary(finding);
      if (summary) patch.summary = summary;
    }

    return Object.keys(patch).length > 0 ? { ...finding, ...patch } : finding;
  });
}

/**
 * 给整份诊断结果补齐字段。
 *
 * 放在引擎层的返回路径上调用（规则版在 diagnose 里已经写好字段，
 * 所以这里主要服务模型版：/api/diagnose 和 Agent 的 finish）。
 */
export function fillDiagnosisFields<T extends { problems: DiagnosisFinding[]; opportunities: DiagnosisFinding[] }>(
  diagnosis: T,
): T {
  return {
    ...diagnosis,
    problems: fillFindingFields(diagnosis.problems),
    opportunities: fillFindingFields(diagnosis.opportunities),
  };
}
