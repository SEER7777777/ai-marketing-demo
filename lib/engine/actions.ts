import type { ActionItem, MerchantProfile, StrategyItem } from "@/lib/types";

const timeframeByPriority = {
  high: "本周内",
  medium: "2 周内",
  low: "本月内",
} as const;

const ownerByChannel = {
  content: "店主 + 店员",
  creator: "店主",
  livestream: "店员（出镜）+ 店主",
  search: "店主",
  localpush: "店主",
} as const;

/**
 * 行动清单引擎：把策略建议翻译成「谁来做、什么时候做」，
 * 再把缺失数据补成一条"今天就能做"的任务 —— 这是留存和复访的关键动作。
 */
export function buildActions(
  profile: MerchantProfile,
  strategies: StrategyItem[],
): ActionItem[] {
  const actions: ActionItem[] = strategies.map((item) => ({
    id: `a_${item.channelId}`,
    title: item.title.replace(/^[^：]{1,6}：/, ""),
    detail: item.action,
    /* 策略里的「为什么」和「预期作用」原样带过来，并进同一张行动卡 */
    rationale: item.rationale,
    expectedEffect: item.expectedEffect,
    owner: ownerByChannel[item.channelId],
    timeframe: timeframeByPriority[item.priority],
    priority: item.priority,
    sourceIds: item.sourceIds,
  }));

  const missing: string[] = [];
  if (profile.creatorHistory === null) missing.push("达人合作历史");
  if (profile.livestreamFreq === null) missing.push("直播频次");
  if (profile.weeklyContentCount === null) missing.push("每周内容条数");

  if (missing.length > 0) {
    actions.unshift({
      id: "a_fill_data",
      title: `补齐 ${missing.length} 项缺失信息`,
      detail: `${missing.join(" / ")}。补齐后评分卡的「数据置信度」会上升，诊断结论也会更具体。`,
      rationale: "这几项缺失会直接拉低诊断的置信度，补它的成本最低、收益最高。",
      owner: "店主",
      timeframe: "今天",
      priority: "high",
      sourceIds: ["src_platform_data"],
    });
  }

  return actions;
}
