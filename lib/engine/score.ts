import { competitors, industry } from "@/lib/mock";
import type { ChannelId, MerchantProfile, ScoreCardResult, ScoreItem } from "@/lib/types";
import { num } from "@/lib/engine/safe";

const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;
const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;

/** 所有分数都限制在 1-5 之间，保留 1 位小数 */
const clamp = (value: number, min = 1, max = 5) =>
  Math.min(max, Math.max(min, Math.round(value * 10) / 10));

/** 每个渠道跑到「最小有效投放额」需要的钱（本产品的评分基准假设） */
const MINIMUM_SPEND: Record<ChannelId, number> = {
  content: 3000,
  creator: 4000,
  livestream: 4000,
  search: 1500,
  localpush: 1500,
};
export const MINIMUM_TOTAL = Object.values(MINIMUM_SPEND).reduce((sum, v) => sum + v, 0);

/** 权重合计 100% */
const WEIGHTS: Record<ScoreItem["key"], number> = {
  goalFit: 0.2,
  budgetFeasibility: 0.15,
  expectedRoi: 0.2,
  differentiation: 0.15,
  executionEase: 0.1,
  dataConfidence: 0.1,
  complianceRisk: 0.1,
};

/** 把某项指标换算成 1-5 的基准分（null 表示没填，按保守值给） */
function percentileScore(value: number | null, pair: { p50: number; p75: number }) {
  if (value === null) return 2.5;
  if (value >= pair.p75) return 4.6;
  if (value >= pair.p50) return 3.6;
  return 2.6;
}

export function buildScoreCard(profile: MerchantProfile): ScoreCardResult {
  const b = industry.benchmarks;
  const totalSpend = profile.channels.reduce((sum, c) => sum + (c.monthlySpend ?? 0), 0);
  const spendOf = (id: ChannelId) => profile.channels.find((c) => c.id === id)?.monthlySpend ?? 0;
  const creatorShare = totalSpend > 0 ? spendOf("creator") / totalSpend : 0;
  const lift = num(profile.goal.targetLiftRate);
  const budget = num(profile.monthlyBudget);
  const avgTicket = num(profile.avgTicket);
  const coverage = budget / MINIMUM_TOTAL;

  const topCreatorCompetitor = [...competitors].sort(
    (x, y) => y.creatorCount30d - x.creatorCount30d,
  )[0];
  const maxLivestream = Math.max(...competitors.map((c) => c.livestreamPerMonth));
  const maxCreatorCount = Math.max(...competitors.map((c) => c.creatorCount30d));
  const highestTicket = Math.max(...competitors.map((c) => c.avgTicket));

  const items: ScoreItem[] = [];

  // ---------------- 1. 目标契合度 20% ----------------
  const goalDeductions: string[] = [];
  const goalMissing: string[] = [];
  let goalScore = 5;
  if (lift > 0.3) {
    goalScore = 2.2;
    goalDeductions.push(`目标核销成交额 提升 ${pct(lift)} 远超常规区间，现有渠道结构下缺少达成路径。`);
  } else if (lift > 0.2) {
    goalScore = 2.8;
    goalDeductions.push(`目标提升 ${pct(lift)} 偏高：需要内容、直播、承接三处同时改善才可能达成。`);
  } else if (lift > 0.15) {
    goalScore = 3.5;
    goalDeductions.push(`目标提升 ${pct(lift)} 略高于保守区间（10%-15%）。`);
  } else if (lift > 0.1) {
    goalScore = 4.2;
  }
  if (budget < 12000) {
    goalScore -= 0.5;
    goalDeductions.push(`月预算 ${money(budget)} 偏低，同时达成 ${pct(lift)} 提升的难度上升。`);
  }
  if (profile.redemptionRate === null) goalMissing.push("核销率未填写，无法估算当前核销成交额 基数。");
  if (profile.repeatRate === null) goalMissing.push("复购率未填写，无法判断增长来自拉新还是复购。");
  items.push({
    key: "goalFit",
    label: "目标契合度",
    weight: WEIGHTS.goalFit,
    score: clamp(goalScore),
    reason: `目标是把${profile.goal.metricLabel}提升 ${pct(lift)}，当前核销率 ${
      profile.redemptionRate === null ? "未填写" : pct(profile.redemptionRate)
    }、行业前 25% 为 ${pct(b.redemptionRate.p75)}；目标与现有转化水平${lift > 0.2 ? "存在明显落差" : "基本匹配"}。`,
    deductions: goalDeductions,
    missingData: goalMissing,
    sourceIds: ["src_platform_data", "src_industry_2026h1"],
  });

  // ---------------- 2. 预算可行性 15% ----------------
  const budgetDeductions: string[] = [];
  let budgetScore =
    coverage >= 2 ? 5 : coverage >= 1.5 ? 4.5 : coverage >= 1.2 ? 4 : coverage >= 1 ? 3.5 : coverage >= 0.7 ? 2.8 : 2;
  if (coverage < 1) {
    budgetDeductions.push(
      `月预算 ${money(budget)} 低于 5 个渠道的最小有效投放额合计 ${money(
        MINIMUM_TOTAL,
      )}，建议只保留 3 个渠道。`,
    );
  } else if (coverage < 1.5) {
    budgetDeductions.push(`预算刚覆盖最小投放额（${money(MINIMUM_TOTAL)}），没有留给测试与迭代的空间。`);
  }
  if (budget > 40000) {
    budgetScore -= 0.5;
    budgetDeductions.push("预算高于 4 万：需要按周分批放量，否则容易在未验证的渠道上超投。");
  }
  items.push({
    key: "budgetFeasibility",
    label: "预算可行性",
    weight: WEIGHTS.budgetFeasibility,
    score: clamp(budgetScore),
    reason: `月预算 ${money(budget)}，是 5 个渠道最小有效投放额合计（${money(
      MINIMUM_TOTAL,
    )}）的 ${(Math.round(coverage * 100) / 100).toFixed(2)} 倍。`,
    deductions: budgetDeductions,
    missingData: [],
    sourceIds: ["src_platform_data", "src_industry_2026h1"],
  });

  // ---------------- 3. 预期投入产出比（ROI） 20% ----------------
  const roiDeductions: string[] = [];
  const roiMissing: string[] = [];
  let roiScore = clamp(
    0.6 * percentileScore(profile.redemptionRate, b.redemptionRate) +
      0.4 * percentileScore(profile.repeatRate, b.repeatRate),
  );
  if ((profile.redemptionRate ?? 0) < b.redemptionRate.p75) {
    roiDeductions.push(
      `核销率 ${profile.redemptionRate === null ? "未填写" : pct(profile.redemptionRate)} 未达行业前 25%（${pct(
        b.redemptionRate.p75,
      )}），直接压低投放的实际产出。`,
    );
  }
  if ((profile.repeatRate ?? 0) < b.repeatRate.p50) {
    roiDeductions.push(`复购率低于行业中位 ${pct(b.repeatRate.p50)}，单客长期价值受限。`);
  }
  if (budget > 40000) {
    roiScore -= 0.4;
    roiDeductions.push("预算显著放大后边际 ROI 通常会下降（模拟判断）。");
  }
  if (budget < 8000) {
    roiScore -= 0.3;
    roiDeductions.push("预算过小，单渠道投不透，跑不出有效样本。");
  }
  if (profile.redemptionRate === null) roiMissing.push("核销率未填写，已用行业中位替代估算。");
  if (profile.repeatRate === null) roiMissing.push("复购率未填写，已用行业中位替代估算。");
  items.push({
    key: "expectedRoi",
    label: "预期投入产出比（ROI）",
    weight: WEIGHTS.expectedRoi,
    score: clamp(roiScore),
    reason: `行业投入产出比（ROI） 中位 ${b.roi.p50}${b.roi.unit}、前 25% 为 ${b.roi.p75}${b.roi.unit}（模拟基准）；本项主要看核销率与复购率在行业中的位置。`,
    deductions: roiDeductions,
    missingData: roiMissing,
    sourceIds: ["src_industry_2026h1", "src_platform_data"],
  });

  // ---------------- 4. 竞争差异化 15% ----------------
  const diffDeductions: string[] = [];
  let diffScore = 3;
  if (creatorShare < 0.35) diffScore += 0.5;
  else diffDeductions.push(`达人占预算 ${pct(creatorShare)}，与竞品打法同质，容易陷入价格竞争。`);
  if (spendOf("localpush") === 0) diffScore += 0.5;
  else diffDeductions.push("本地推已在投放，失去了先发占位优势。");
  if (avgTicket >= highestTicket) diffScore += 0.3;
  if (profile.creatorHistory === "ongoing") diffScore += 0.3;
  if (profile.creatorHistory === "none") {
    diffScore -= 0.5;
    diffDeductions.push("没有达人合作积累，内容冷启动会比竞品慢。");
  }
  if ((profile.livestreamFreq ?? "none") !== "weekly") {
    diffScore -= 0.6;
    diffDeductions.push(
      `直播频次低于 ${topCreatorCompetitor.name}（每月 ${maxLivestream} 场），在核销承接环节处于下风。`,
    );
  }
  items.push({
    key: "differentiation",
    label: "竞争差异化",
    weight: WEIGHTS.differentiation,
    score: clamp(diffScore),
    reason: `同商圈 3 家竞品：客单价 ${competitors
      .map((c) => c.avgTicket)
      .join(" / ")} 元，月合作达人最多 ${maxCreatorCount} 位，月直播最多 ${maxLivestream} 场；本店客单价 ${money(
      avgTicket,
    )}。`,
    deductions: diffDeductions,
    missingData: [],
    sourceIds: ["src_competitor_tracking", "src_consumer_survey"],
  });

  // ---------------- 5. 执行难度 10%（分数越高＝越容易落地） ----------------
  const execDeductions: string[] = [];
  const execMissing: string[] = [];
  let execScore = 3.8;
  if (profile.storeCount === 1) execScore += 0.4;
  else execDeductions.push(`共 ${profile.storeCount} 家门店，方案需要逐店落地，执行成本更高。`);
  if (profile.weeklyContentCount === null) {
    execScore -= 0.5;
    execMissing.push("每周内容条数未填写，无法判断产能是否够支撑每周 3 条。");
  } else if (profile.weeklyContentCount < 3) {
    execScore -= 0.8;
    execDeductions.push(
      `现有内容产能每周 ${profile.weeklyContentCount} 条，低于方案要求的 3 条，需要额外人力或外包。`,
    );
  }
  if ((profile.livestreamFreq ?? "none") !== "weekly") {
    execScore -= 0.8;
    execDeductions.push("直播经验不足，需要先解决出镜人、场地与档期问题。");
  }
  if (budget < 12000) {
    execScore -= 0.4;
    execDeductions.push("预算有限，5 个渠道同时推进人手不够。");
  }
  items.push({
    key: "executionEase",
    label: "执行难度",
    weight: WEIGHTS.executionEase,
    score: clamp(execScore),
    reason: "分数越高代表越容易落地。判断依据是门店数、自有内容产能、直播经验与预算余地。",
    deductions: execDeductions,
    missingData: execMissing,
    sourceIds: ["src_platform_data"],
  });

  // ---------------- 6. 数据置信度 10% ----------------
  const confMissing: string[] = [];
  const confDeductions: string[] = [];
  let confScore = 5;
  if (profile.creatorHistory === null) {
    confScore -= 0.6;
    confMissing.push("达人合作历史未填写。");
  }
  if (profile.livestreamFreq === null) {
    confScore -= 0.6;
    confMissing.push("直播频次未填写。");
  }
  if (profile.weeklyContentCount === null) {
    confScore -= 0.6;
    confMissing.push("每周内容条数未填写。");
  }
  if (profile.redemptionRate === null) {
    confScore -= 0.8;
    confMissing.push("核销率未填写，核销相关结论只能用行业中位代估。");
  }
  if (profile.repeatRate === null) {
    confScore -= 0.8;
    confMissing.push("复购率未填写，复购相关结论只能用行业中位代估。");
  }
  confScore -= 0.3;
  confDeductions.push("商家经营数据为自报口径，未经平台校验。");
  confScore -= 0.2;
  confDeductions.push("竞品数据基于公开可见内容统计，可能存在滞后。");
  confScore -= 0.2;
  confDeductions.push("行业基准为模拟数据，不代表真实行业水平。");
  const confidenceScore = clamp(confScore);
  items.push({
    key: "dataConfidence",
    label: "数据置信度",
    weight: WEIGHTS.dataConfidence,
    score: confidenceScore,
    reason: `共 ${
      [profile.creatorHistory, profile.livestreamFreq, profile.weeklyContentCount, profile.redemptionRate, profile.repeatRate].filter(
        (v) => v === null,
      ).length
    } 项关键信息缺失；来源中 ${confDeductions.length} 项为弱校验数据。`,
    deductions: confDeductions,
    missingData: confMissing,
    sourceIds: ["src_industry_2026h1", "src_competitor_tracking", "src_platform_data"],
  });

  // ---------------- 7. 合规风险 10%（分数越高＝越安全） ----------------
  const compDeductions: string[] = [];
  let compScore = 5;
  if (lift >= 0.2) {
    compScore -= 0.5;
    compDeductions.push("目标提升幅度较高，对外表述必须避免被理解为收益承诺。");
  }
  items.push({
    key: "complianceRisk",
    label: "合规风险",
    weight: WEIGHTS.complianceRisk,
    score: clamp(compScore),
    reason:
      "方案不包含自动投流执行、不承诺收益、不使用非授权抓取数据；风险主要来自目标表述与数据口径，而非动作本身。",
    deductions: compDeductions,
    missingData: [],
    sourceIds: ["src_platform_data"],
  });

  // ---------------- 总分与整体置信度 ----------------
  const totalScore = Math.round(items.reduce((sum, item) => sum + item.score * item.weight, 0) * 10) / 10;
  const totalPercent = Math.round((totalScore / 5) * 100);
  const grade =
    totalScore >= 4.2 ? "优秀" : totalScore >= 3.5 ? "良好" : totalScore >= 2.8 ? "一般" : "偏弱";

  const level = confidenceScore >= 4 ? "high" : confidenceScore >= 2.8 ? "medium" : "low";
  const confidence = {
    level: level as "high" | "medium" | "low",
    label: level === "high" ? "高" : level === "medium" ? "中" : "低",
    percent: Math.round((confidenceScore / 5) * 100),
    reason:
      level === "high"
        ? "关键信息基本齐全，来源以行业基准与调研数据为主，结论可用于内部讨论。"
        : level === "medium"
          ? "存在未填写的关键信息或弱校验数据，结论方向可用，具体数字需谨慎引用。"
          : "关键信息缺失较多，建议先补齐信息再据此做投放决策。",
  };

  return { items, totalScore, totalPercent, grade, confidence };
}
