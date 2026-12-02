import { industry } from "@/lib/mock";
import type { MerchantProfile, SimulationMetric, SimulationResult } from "@/lib/types";
import { num } from "@/lib/engine/safe";

const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;
const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;
const roundTo = (value: number, unit: number) => Math.round(value / unit) * unit;

/* ==================== 目标区间：唯一算法 ==================== */

export interface GoalLiftRange {
  /** 结构优化系数（0.80 - 1.15） */
  factor: number;
  /** 按行业中位 ROI 反推的当前核销成交额基数 */
  currentGmv: number;
  /** 模拟区间下沿（元） */
  lowGmv: number;
  /** 模拟区间上沿（元） */
  highGmv: number;
  /** 下沿对应的提升率（0-1 小数，可为负） */
  lowLift: number;
  /** 上沿对应的提升率（0-1 小数） */
  highLift: number;
}

/**
 * 目标提升区间。
 *
 * 为什么抽成独立函数：模拟区间引擎和指标卡都要用它。
 * 两边各算一遍，同一个商户就会得到两个不同区间 —— 这正是我们要根除的问题。
 */
export function goalLiftRange(profile: MerchantProfile): GoalLiftRange {
  const b = industry.benchmarks;
  const budget = num(profile.monthlyBudget);
  const redemption = profile.redemptionRate ?? b.redemptionRate.p50;
  const repeat = profile.repeatRate ?? b.repeatRate.p50;

  // 结构优化系数：转化水平越好、预算越"够用"，系数越高（0.80 - 1.15）
  let factor = 1;
  if (redemption >= b.redemptionRate.p75) factor += 0.08;
  else if (redemption >= b.redemptionRate.p50) factor += 0.03;
  else factor -= 0.05;
  if (repeat >= b.repeatRate.p50) factor += 0.03;
  if (budget < 12000) factor -= 0.12;
  if (budget > 40000) factor -= 0.05;
  factor = Math.max(0.8, Math.min(1.15, factor));

  const currentGmv = budget * b.roi.p50;
  const lowGmv = roundTo(currentGmv * factor, 500);
  const highGmv = roundTo(budget * b.roi.p75 * factor, 500);

  return {
    factor,
    currentGmv,
    lowGmv,
    highGmv,
    /* 预算为 0 时不做除法，避免算出 NaN 一路传下去 */
    lowLift: currentGmv > 0 ? lowGmv / currentGmv - 1 : 0,
    highLift: currentGmv > 0 ? highGmv / currentGmv - 1 : 0,
  };
}

/* ==================== 模拟区间 ==================== */

/**
 * 模拟区间引擎：全部输出都标注「模拟」。
 * 模型保持极简、可解释：月预算 × 行业 ROI 区间 × 结构优化系数。
 */
export function simulate(profile: MerchantProfile): SimulationResult {
  const b = industry.benchmarks;
  const budget = num(profile.monthlyBudget);
  const redemption = profile.redemptionRate ?? b.redemptionRate.p50;

  /* 系数和区间只有一份算法，定义在 goalLiftRange 里，指标卡也读它 */
  const { factor, lowGmv, highGmv, lowLift, highLift } = goalLiftRange(profile);

  const redemptionLow = Math.min(0.72, redemption + 0.02);
  const redemptionHigh = Math.min(0.75, redemption + 0.08);

  const cacLow = Math.round(b.cac.p75 / factor);
  const cacHigh = Math.round(b.cac.p50 / factor);
  const visitsLow = Math.round(10000 / cacHigh);
  const visitsHigh = Math.round(10000 / cacLow);

  const metrics: SimulationMetric[] = [
    {
      key: "gmv",
      label: "月核销成交额",
      unit: "元",
      low: lowGmv,
      high: highGmv,
      basis: `月预算 ${money(budget)} × 行业投入产出比（ROI） 区间 ${b.roi.p50}-${b.roi.p75}${b.roi.unit} × 结构优化系数 ${factor.toFixed(2)}`,
      sourceIds: ["src_industry_2026h1", "src_platform_data"],
    },
    {
      key: "redemptionRate",
      label: "核销率",
      unit: "%",
      low: redemptionLow,
      high: redemptionHigh,
      basis: `当前核销率 ${pct(redemption)}，以行业前 25% 水平 ${pct(b.redemptionRate.p75)} 作为上限参考`,
      sourceIds: ["src_industry_2026h1", "src_platform_data"],
    },
    {
      key: "cac",
      label: "单次到店核销成本",
      unit: "元",
      low: cacLow,
      high: cacHigh,
      basis: `行业获客成本中位 ${b.cac.p50} ${b.cac.unit}、前 25% 为 ${b.cac.p75} ${b.cac.unit}（越低越好），按系数 ${factor.toFixed(2)} 折算`,
      sourceIds: ["src_industry_2026h1"],
    },
    {
      key: "visits",
      label: "每万元预算带来的到店核销人次",
      unit: "次",
      low: visitsLow,
      high: visitsHigh,
      basis: "由单次核销成本区间反推：10000 ÷ 单次核销成本",
      sourceIds: ["src_industry_2026h1", "src_consumer_survey"],
    },
  ];

  const target = num(profile.goal.targetLiftRate);
  const midLift = (lowLift + highLift) / 2;
  const goalAssessment =
    target <= lowLift
      ? {
          achievable: true,
          text: `目标提升 ${pct(target)} 低于模拟区间下限 ${pct(lowLift)}，属于保守目标，达成难度较低。`,
        }
      : target <= highLift
        ? {
            achievable: true,
            text: `目标提升 ${pct(target)} 落在模拟区间 ${pct(lowLift)} ~ ${pct(highLift)} 之内，${
              target > midLift ? "已接近区间上半段，需要严格执行节奏" : "实现把握相对充分"
            }。`,
          }
        : {
            achievable: false,
            text: `目标提升 ${pct(target)} 高于模拟区间上限 ${pct(highLift)}，按当前渠道结构难以达成，建议拆成 2-3 个阶段目标。`,
          };

  return {
    isSimulated: true,
    disclaimer:
      "以下区间为基于模拟数据的推算，标注「模拟」：不是预测，也不构成任何收益承诺。",
    metrics,
    goalAssessment,
    assumptions: [
      "预算按计划全额投放，未考虑季节性波动与竞品反击。",
      "核销率与复购率沿用商家自报口径，未经平台校验。",
      "行业投入产出比（ROI）、获客成本取自模拟行业基准，仅用于演示对比。",
      "区间为推算结果，实际结果会因执行质量与外部环境变化。",
    ],
  };
}