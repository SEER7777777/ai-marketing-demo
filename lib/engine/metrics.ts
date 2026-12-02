/**
 * 指标卡的唯一事实源
 *
 * 规则版、单次模型版、Agent 版三个入口，仪表盘都从这里取数。
 * 模型只能写 hint 和 tone，不能增删指标、不能改数值。
 *
 * 仪表盘四格的分工（四个数，四个不同的问题）：
 *   核销率     → 转化效率：钱投出去有多少变成到店生意
 *   复购率     → 客户留存：靠拉新撑还是靠老客撑
 *   达人依赖度 → 预算结构：钱压得集中不集中
 *   目标可行性 → 目标现实性：这个目标到底能不能达成
 */

import { goalLiftRange } from "@/lib/engine/simulate";
import { num } from "@/lib/engine/safe";
import { industry } from "@/lib/mock";
import type { DiagnosisMetric, MerchantProfile, MetricKey as TypesMetricKey, Tone } from "@/lib/types";

const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;
const signedPct = (value: number) => `${value >= 0 ? "+" : ""}${Math.round(value * 1000) / 10}%`;
const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;

/* ==================== 指标白名单 ==================== */

export const METRIC_KEYS = [
  "redemptionRate",
  "repeatRate",
  "creatorShare",
  "goalFeasibility",
  "monthlyBudget",
  "targetLift",
  "grossMarginRate",
] as const;

export type MetricKey = (typeof METRIC_KEYS)[number];

/**
 * 编译期断言：这里的 METRIC_KEYS 必须和 lib/types.ts 里的 MetricKey 完全一致。
 *
 * 为什么要在两个地方各写一份：types.ts 不能 import 这个文件（否则循环依赖），
 * 所以键名只能重复定义。重复就有漂移风险 —— 这两行断言让「漂移」变成编译错误，
 * 而不是上线后某个指标卡的 key 查不到值。
 */
type AssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const METRIC_KEYS_SATISFIES_TYPES: AssertEqual<MetricKey, TypesMetricKey> = true;
void METRIC_KEYS_SATISFIES_TYPES;

/** key → 中文名。prompt 和页面都用它，避免两处写法不一致 */
export const METRIC_LABELS: Record<MetricKey, string> = {
  redemptionRate: "核销率",
  repeatRate: "复购率（90 天）",
  creatorShare: "达人依赖度",
  goalFeasibility: "目标可行性",
  monthlyBudget: "月预算",
  targetLift: "目标提升",
  grossMarginRate: "毛利率",
};

/* ==================== 取值 ==================== */

export function buildMetricRegistry(profile: MerchantProfile): Record<MetricKey, DiagnosisMetric> {
  const b = industry.benchmarks;

  const totalSpend = profile.channels.reduce((sum, c) => sum + (c.monthlySpend ?? 0), 0);
  const creatorSpend = profile.channels.find((c) => c.id === "creator")?.monthlySpend ?? 0;
  const creatorShare = totalSpend > 0 ? creatorSpend / totalSpend : null;
  const targetLift = num(profile.goal.targetLiftRate);

  const redemption = profile.redemptionRate;
  const repeat = profile.repeatRate;
  const margin = profile.grossMarginRate;

  const redemptionTone: Tone =
    (redemption ?? 0) >= b.redemptionRate.p75
      ? "good"
      : (redemption ?? 0) >= b.redemptionRate.p50
        ? "warn"
        : "bad";

  const repeatTone: Tone =
    (repeat ?? 0) >= b.repeatRate.p75 ? "good" : (repeat ?? 0) >= b.repeatRate.p50 ? "warn" : "bad";

  const marginTone: Tone =
    margin === null ? "neutral" : margin >= 0.55 ? "good" : margin >= 0.4 ? "warn" : "bad";

  const creatorTone: Tone =
    creatorShare === null ? "neutral" : creatorShare >= 0.35 ? "warn" : "good";

  /* 目标可行性：把「我想涨 20%」变成「这个目标现实吗」—— 区间算法和模拟引擎共用一份 */
  const liftRange = goalLiftRange(profile);
  const goalFillable = targetLift > 0;
  const goalTone: Tone = !goalFillable
    ? "neutral"
    : targetLift <= liftRange.lowLift
      ? "good"
      : targetLift <= liftRange.highLift
        ? "warn"
        : "bad";
  const goalValue = !goalFillable
    ? "未填写"
    : targetLift <= liftRange.lowLift
      ? "保守可达"
      : targetLift <= liftRange.highLift
        ? "区间内可达"
        : "偏高";

  return {
    redemptionRate: {
      label: METRIC_LABELS.redemptionRate,
      value: redemption === null ? "未填写" : pct(redemption),
      hint: `行业前 25% 是 ${pct(b.redemptionRate.p75)}`,
      tone: redemptionTone,
    },
    repeatRate: {
      label: METRIC_LABELS.repeatRate,
      value: repeat === null ? "未填写" : pct(repeat),
      hint: `行业中位是 ${pct(b.repeatRate.p50)}`,
      tone: repeatTone,
    },
    creatorShare: {
      label: METRIC_LABELS.creatorShare,
      value: creatorShare === null ? "未填写" : pct(creatorShare),
      hint:
        creatorShare === null
          ? "达人投入未填写"
          : `其余 4 个渠道合计只剩 ${pct(1 - creatorShare)}`,
      tone: creatorTone,
    },
    goalFeasibility: {
      label: METRIC_LABELS.goalFeasibility,
      value: goalValue,
      hint: goalFillable
        ? `模拟区间 ${signedPct(liftRange.lowLift)} ~ ${signedPct(liftRange.highLift)}`
        : "填写目标后才判断",
      tone: goalTone,
    },
    monthlyBudget: {
      label: METRIC_LABELS.monthlyBudget,
      value: money(num(profile.monthlyBudget)),
      hint:
        creatorShare === null ? "达人投入未填写" : `达人占了 ${pct(creatorShare * 100 / 100)}`,
      /* 修掉原来的借位：月预算这张卡不该替达人依赖度报警 */
      tone: "neutral",
    },
    targetLift: {
      label: METRIC_LABELS.targetLift,
      value: targetLift === 0 ? "未填写" : pct(targetLift),
      hint: "核销成交额的目标增幅",
      tone: targetLift > 0.2 ? "bad" : "neutral",
    },
    grossMarginRate: {
      label: METRIC_LABELS.grossMarginRate,
      value: margin === null ? "未填写" : pct(margin),
      hint: "客单价扣掉每单变动成本之后的剩余比例",
      tone: marginTone,
    },
  };
}

/**
 * 仪表盘固定这 4 格，顺序不动。
 * 顺序本身是一段叙事：转化效率 → 客户留存 → 预算结构 → 目标现实性
 */
export const DEFAULT_METRIC_KEYS: MetricKey[] = [
  "redemptionRate",
  "repeatRate",
  "creatorShare",
  "goalFeasibility",
];

export function buildDefaultMetrics(profile: MerchantProfile): DiagnosisMetric[] {
  const registry = buildMetricRegistry(profile);
  return DEFAULT_METRIC_KEYS.map((key) => registry[key]);
}