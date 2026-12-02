import { industry } from "@/lib/mock";
import type { MerchantProfile, StrategyItem } from "@/lib/types";

const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;

/**
 * 策略建议引擎：5 个渠道各一条，全部基于「当前数据 + 行业基准 + 消费者洞察」，
 * 每条都必须写清「做什么 / 为什么 / 预期作用（不承诺）」。
 */
export function buildStrategies(profile: MerchantProfile): StrategyItem[] {
  const b = industry.benchmarks;
  const spendOf = (id: string) => profile.channels.find((c) => c.id === id)?.monthlySpend ?? 0;

  return [
    {
      id: "s_content",
      channelId: "content",
      title: "内容：固定每周 3 条「实拍型」短视频",
      action:
        "1 条明档炭火出品实拍 + 1 条双人套餐分量对比 + 1 条顾客到店视角；标题和话题带上「深圳 南山 烤肉」等搜索词。",
      rationale: `消费者调研显示 61% 的到店决策受实拍内容影响；当前每周产出${
        profile.weeklyContentCount === null ? "未填写" : ` ${profile.weeklyContentCount} 条`
      }，行业前 25% 水平为每周 ${b.contentWeeklyPosts.p75} ${b.contentWeeklyPosts.unit}。`,
      expectedEffect: "提升自然流量与搜索曝光的供给量，降低对付费达人的依赖（模拟测算，不代表承诺）。",
      priority: (profile.weeklyContentCount ?? 0) < b.contentWeeklyPosts.p50 ? "high" : "medium",
      sourceIds: ["src_consumer_survey", "src_industry_2026h1"],
    },
    {
      id: "s_creator",
      channelId: "creator",
      title: "达人：从「广撒」改为「按核销结算」的测试型合作",
      action: `先选 3 位腰部达人，单条成本控制在 ${money(
        b.creatorCostPerPost.p50,
      )} 以内，合作条款写明核销口径；跑 2 周后按单条核销成本决定是否追加。`,
      rationale: `当前达人投入 ${money(spendOf("creator"))}；行业单条成本中位 ${money(
        b.creatorCostPerPost.p50,
      )}、前 25% 为 ${money(b.creatorCostPerPost.p75)}（越低越好）。`,
      expectedEffect: "把达人预算从固定支出变成可验证的测试，避免一次性锁定档期。",
      priority: "high",
      sourceIds: ["src_creator_benchmark", "src_competitor_tracking"],
    },
    {
      id: "s_livestream",
      channelId: "livestream",
      title: "直播：固定每周 1 场，只挂核销型套餐",
      action:
        "固定档期（如每周四 19:30）；直播前 3 小时发一条预告短视频；主打 168-198 元双人套餐，不做低价引流款。",
      rationale: `同商圈竞品 A 每月直播 8 场，是覆盖率最高的承接方式；当前直播频次${
        profile.livestreamFreq === null ? "未填写" : profile.livestreamFreq === "none" ? "为零" : "偏低"
      }。`,
      expectedEffect: "提升套餐动销与到店核销率（模拟测算，不代表承诺）。",
      priority: profile.livestreamFreq === "weekly" ? "medium" : "high",
      sourceIds: ["src_competitor_tracking", "src_consumer_survey"],
    },
    {
      id: "s_search",
      channelId: "search",
      title: "搜索与团购卡：补齐关键词与套餐信息",
      action:
        "补齐「深圳烤肉」「南山烤肉」「双人套餐」等关键词；团购卡头图换成出品实拍；周末午市单独做一张卡。",
      rationale: `消费者调研显示周末午市搜索来源占比高于工作日 12 个百分点；当前搜索与团购卡投入仅 ${money(
        spendOf("search"),
      )}。`,
      expectedEffect: "承接「已经想吃烤肉」的高意愿客人，通常比内容种草的转化路径更短（模拟）。",
      priority: "medium",
      sourceIds: ["src_consumer_survey", "src_platform_data"],
    },
    {
      id: "s_localpush",
      channelId: "localpush",
      title: "本地推：从 0 起步，用小预算跑出单次核销成本",
      action: `设置日预算 ${money(100)}-${money(
        200,
      )}，定向门店 3km 内 25-35 岁人群，只投核销型套餐，跑 7 天看单次核销成本。`,
      rationale: `行业本地推千次曝光成本 中位 ${b.localPushCpm.p50} ${b.localPushCpm.unit}、前 25% 为 ${b.localPushCpm.p75} ${b.localPushCpm.unit}（越低越好）；当前本地推投入 ${money(
        spendOf("localpush"),
      )}，是同商圈里的空白位。`,
      expectedEffect: "用可控小预算验证新渠道，先拿到成本数据再决定是否放量（模拟）。",
      priority: spendOf("localpush") === 0 ? "high" : "low",
      sourceIds: ["src_industry_2026h1", "src_platform_data"],
    },
  ];
}
