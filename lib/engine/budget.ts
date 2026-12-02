import { industry } from "@/lib/mock";
import type { BudgetPlan, ChannelId, MerchantProfile } from "@/lib/types";
import { num } from "@/lib/engine/safe";

const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;

/** 基础权重：这是本产品的核心假设，面试官一定会问「为什么这么分」 */
const BASE_WEIGHTS: Record<ChannelId, number> = {
  content: 0.2,
  creator: 0.3,
  livestream: 0.25,
  search: 0.15,
  localpush: 0.1,
};

const LABELS: Record<ChannelId, string> = {
  content: "短视频自运营",
  creator: "达人探店",
  livestream: "直播",
  search: "搜索与团购卡",
  localpush: "本地推",
};

const REASONS: Record<ChannelId, string> = {
  content: "自有内容产能是长期免费流量来源，优先补齐。",
  creator: "保留达人拉新能力，但按核销效果决定是否续投。",
  livestream: "核销承接效率较高的场景，需要稳定档期而不是零散开播。",
  search: "承接高意愿搜索流量，投入小、见效路径短。",
  localpush: "全新渠道，小额测试为主，跑出成本再放量。",
};

/**
 * 预算分配引擎：纯函数。
 * 月预算一变（滑块拖动），这里立刻重算，所以分配建议和评分卡都能实时联动。
 */
export function buildBudgetPlan(profile: MerchantProfile): BudgetPlan {
  const weights: Record<ChannelId, number> = { ...BASE_WEIGHTS };
  const spendOf = (id: ChannelId) => profile.channels.find((c) => c.id === id)?.monthlySpend ?? 0;
  const budget = num(profile.monthlyBudget);

  // 规则 1：没合作过达人 → 降达人权重，把钱给自有内容和直播
  if (profile.creatorHistory === "none") {
    weights.creator -= 0.08;
    weights.content += 0.05;
    weights.livestream += 0.03;
  }
  // 规则 2：没做过直播 → 需要先建能力
  if (profile.livestreamFreq === "none") {
    weights.livestream += 0.05;
    weights.creator -= 0.05;
  }
  // 规则 3：核销率未进行业前 25% → 优先补承接渠道（直播 + 搜索）
  if ((profile.redemptionRate ?? 0) < industry.benchmarks.redemptionRate.p75) {
    weights.livestream += 0.03;
    weights.search += 0.02;
    weights.creator -= 0.05;
  }
  // 规则 4：本地推没投过 → 固定留出 8% 测试预算
  if (spendOf("localpush") === 0) {
    weights.localpush = 0.08;
  }
  // 规则 5：预算偏小时收窄到主渠道，避免每路都投不透
  if (budget < 12000) {
    weights.creator *= 0.8;
    weights.search *= 0.8;
    weights.localpush *= 0.7;
  }

  // 归一化，保证权重和 = 1
  const channelIds = Object.keys(weights) as ChannelId[];
  const totalWeight = channelIds.reduce((sum, id) => sum + weights[id], 0);

  const raw = channelIds.map((id) => ({
    channelId: id,
    label: LABELS[id],
    ratio: weights[id] / totalWeight,
    amount: (budget * weights[id]) / totalWeight,
  }));

  // 取整到 100 元，尾差补到金额最大的一路，保证「合计 = 月预算」
  const rounded = raw.map((item) => ({
    ...item,
    amount: Math.round(item.amount / 100) * 100,
  }));
  const drift = budget - rounded.reduce((sum, item) => sum + item.amount, 0);
  const maxIndex = rounded.reduce(
    (best, item, index) => (item.amount > rounded[best].amount ? index : best),
    0,
  );
  rounded[maxIndex] = { ...rounded[maxIndex], amount: rounded[maxIndex].amount + drift };

  const allocations = rounded.map((item) => ({
    ...item,
    currentSpend: spendOf(item.channelId),
    delta: item.amount - spendOf(item.channelId),
    reason: REASONS[item.channelId],
  }));

  const notes: string[] = [];
  if (budget < 12000) {
    notes.push("预算低于 1.2 万：建议只做 3 个主渠道，避免每个渠道都投不透。");
  }
  if (budget > 40000) {
    notes.push("预算高于 4 万：建议按 2-3 周为单位分批放量，先看单条/单场核销成本再决定追加。");
  }
  if (spendOf("localpush") === 0) {
    notes.push(`本地推建议先投 ${money(Math.round(budget * 0.08))} 做小规模测试。`);
  }
  notes.push("以上为基于模拟数据的建议，不构成收益承诺。");

  return { monthlyBudget: budget, allocations, notes };
}
