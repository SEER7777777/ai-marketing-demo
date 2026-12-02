/**
 * 把模型交的指标清单，收敛成固定 4 张卡
 *
 * 铁律：仪表盘是哪 4 个数，由代码决定，模型无权增删。
 * 模型只能对固定 4 个指标各写一句解读（hint）和语气（tone）。
 *
 * 为什么收得这么紧：规则版、单次模型版、Agent 版三个入口必须给出同一组指标。
 * 只要允许模型挑指标，三边就会出现不同组合 —— 商户会以为产品在瞎说。
 * 模型想强调别的指标，写进 problems 的正文去，不要动仪表盘。
 */

import { DEFAULT_METRIC_KEYS, buildMetricRegistry } from "@/lib/engine/metrics";
import type { MetricKey } from "@/lib/engine/metrics";
import type { DiagnosisMetric, MerchantProfile, Tone } from "@/lib/types";

const TONES: Tone[] = ["good", "warn", "bad", "neutral"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFixedKey(value: unknown): value is MetricKey {
  return typeof value === "string" && (DEFAULT_METRIC_KEYS as string[]).includes(value);
}

export interface PrepareResult {
  /** 收敛后的交卷内容，直接丢给 validateDiagnosis */
  draft: unknown;
  /** 口径修正记录，写进 Trace */
  notes: string[];
}

export function prepareDraft(raw: unknown, profile: MerchantProfile): PrepareResult {
  const notes: string[] = [];

  if (!isRecord(raw)) {
    return { draft: raw, notes: ["交卷内容不是一个对象"] };
  }

  const registry = buildMetricRegistry(profile);
  const requested = Array.isArray(raw.metrics) ? raw.metrics : [];
  const overrides = new Map<MetricKey, { hint?: string; tone?: Tone }>();

  for (const item of requested) {
    if (!isRecord(item)) continue;

    const key = item.key;
    if (!isFixedKey(key)) {
      notes.push(`忽略了仪表盘外的指标「${String(key)}」，它的解读应写进 problems`);
      continue;
    }

    const hint =
      typeof item.hint === "string" && item.hint.trim().length > 0 ? item.hint.trim() : undefined;
    const tone = TONES.includes(item.tone as Tone) ? (item.tone as Tone) : undefined;
    overrides.set(key, { hint, tone });
  }

  /* 无论模型给了什么，输出永远是固定 4 个、固定顺序、固定数值 */
  const metrics: DiagnosisMetric[] = DEFAULT_METRIC_KEYS.map((key) => {
    const official = registry[key];
    const mine = overrides.get(key);
    return {
      label: official.label,
      value: official.value,
      hint: mine?.hint ?? official.hint,
      tone: mine?.tone ?? official.tone,
    };
  });

  return { draft: { ...raw, metrics }, notes };
}