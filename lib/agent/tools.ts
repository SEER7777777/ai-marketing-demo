/**
 * Agent 的工具层
 *
 * 三条规则：
 * 1) 工具自己校验入参 —— 模型传进来的参数不可信，不能假定它对。
 * 2) 工具只返回「事实数据」，不返回结论和文案 —— 结论由模型写，这样才叫 Agent。
 * 3) 查不到就说查不到（matched / note），绝不假装匹配。
 *
 * 注意：这里只 import type，编译后不会真的引用 lib/ai/client，
 * 所以不会有任何环境变量泄露风险。
 */

import type { AgentTool, ToolRegistry } from "@/lib/agent/types";
import type { ChatToolSpec } from "@/lib/ai/client";
import { marginRate, ratio } from "@/lib/engine/derive";
import { extractSlots } from "@/lib/engine/extract";
import { MINIMUM_TOTAL } from "@/lib/engine/score";
import { competitors as allCompetitors, consumerInsights, industry, merchant } from "@/lib/mock";
import type { ChannelId } from "@/lib/types";

/* ==================== 小工具：安全读取入参 ==================== */

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/* ==================== 工具 1：行业基准 ==================== */

const getIndustryBenchmark: AgentTool = {
  name: "get_industry_benchmark",
  description:
    "查询指定城市、指定行业的营销基准数据（p50 = 行业中位水平，p75 = 行业前 25% 水平）。" +
    "凡是需要判断「这家店某个指标算好还是差」，都必须先调用它拿基准，不许自己编造数值。",
  parameters: {
    type: "object",
    properties: {
      industry: { type: "string", description: "行业，例如「餐饮-烤肉」" },
      city: { type: "string", description: "城市，例如「深圳」" },
    },
    required: ["industry", "city"],
    additionalProperties: false,
  },
  run: (args) => {
    const industryName = asString(args.industry, industry.industry);
    const city = asString(args.city, industry.city);
    const matched = industryName === industry.industry && city === industry.city;

    return {
      matched,
      note: matched
        ? "已找到匹配的行业基准"
        : `没有「${industryName} / ${city}」的专属基准，下面是${industry.industry} / ${industry.city}的数据，使用时必须说明这是替代口径`,
      industry: industry.industry,
      city: industry.city,
      period: industry.period,
      sourceId: industry.sourceId,
      // 转成数组：模型按条目读更稳，不容易漏字段
      benchmarks: Object.entries(industry.benchmarks).map(([key, b]) => ({
        key,
        label: b.label,
        unit: b.unit,
        p50: b.p50,
        p75: b.p75,
        better: b.better,
        betterText: b.better === "high" ? "越高越好" : "越低越好",
      })),
    };
  },
};

/* ==================== 工具 2：竞品扫描 ==================== */

const getCompetitorScan: AgentTool = {
  name: "get_competitor_scan",
  description:
    "扫描门店周边指定公里内的同类竞品，返回每家竞品的客单价、团购价、评分、" +
    "近 30 天合作达人数、月直播场次、内容侧重与威胁等级。" +
    "用于判断本店在「直播频次」「达人规模」这些维度上到底差多少。",
  parameters: {
    type: "object",
    properties: {
      radius_km: { type: "number", description: "扫描半径（公里），不填默认 5" },
    },
    required: [],
    additionalProperties: false,
  },
  run: (args) => {
    const radiusKm = asNumber(args.radius_km, 5);
    const list = allCompetitors
      .filter((c) => c.distanceKm <= radiusKm)
      .map((c) => ({
        competitorId: c.id,
        name: c.name,
        distanceKm: c.distanceKm,
        avgTicket: c.avgTicket,
        groupDealPrice: c.groupDealPrice,
        rating: c.rating,
        creatorCount30d: c.creatorCount30d,
        livestreamPerMonth: c.livestreamPerMonth,
        contentFocus: c.contentFocus,
        threatLevel: c.threatLevel,
        sourceId: c.sourceId,
      }));

    return {
      radiusKm,
      total: list.length,
      competitors: list,
      note:
        list.length === 0
          ? `半径 ${radiusKm} 公里内没有抽到竞品数据，请扩大半径，或明确说明竞品数据缺失`
          : "以上为公开可见内容统计，可能存在滞后与遗漏，不可当作全量事实",
    };
  },
};

/* ==================== 工具 3：消费者洞察 ==================== */

const getConsumerInsights: AgentTool = {
  name: "get_consumer_insights",
  description:
    "查询消费者洞察（客群、洞察结论、证据、对经营的含义）。可按关键词筛选，例如「复购」「双人」「周末」。" +
    "凡是涉及「客人为什么不来」「为什么买」「该主推什么」的结论，都要以这里的证据为依据。",
  parameters: {
    type: "object",
    properties: {
      keyword: {
        type: "string",
        description: "可选。按客群或洞察内容筛选的关键词，例如「复购」「双人套餐」「周末」",
      },
    },
    required: [],
    additionalProperties: false,
  },
  run: (args) => {
    const keyword = asString(args.keyword);
    const all = consumerInsights.map((item) => ({
      id: item.id,
      segment: item.segment,
      insight: item.insight,
      evidence: item.evidence,
      implication: item.implication,
      sourceId: item.sourceId,
    }));

    const hits = keyword
      ? all.filter((item) => `${item.segment}${item.insight}${item.implication}`.includes(keyword))
      : all;

    return {
      keyword: keyword || null,
      total: hits.length,
      insights: hits,
      note:
        hits.length === 0
          ? `没有命中「${keyword}」的洞察，可以换个关键词，或直接不传 keyword 取全部`
          : "证据来自模拟消费者调研，属于演示数据",
    };
  },
};

/* ==================== 工具 4：算派生指标 ==================== */

const calcMetrics: AgentTool = {
    name: "calc_metrics",
    description:
      "计算商家自己的派生指标：毛利率、核销率、复购率、预算覆盖率、达人预算占比，" +
      "以及按行业 ROI 区间推算的核销成交额区间和单次核销成本区间。" +
      "凡是需要算数的地方都必须调用它，不许心算 —— 金额与比例的最终口径以本工具返回为准。",
    parameters: {
      type: "object",
      properties: {
        monthly_budget: { type: "number", description: "月抖音预算（元）。必填" },
        avg_ticket: { type: "number", description: "客单价（元），可选" },
        cost_per_order: { type: "number", description: "每单变动成本（元），可选" },
        sold_orders: { type: "number", description: "近 30 天售出团购单数，可选" },
        redeemed_orders: { type: "number", description: "近 30 天到店核销单数，可选" },
        visited_customers: { type: "number", description: "近 90 天到店客数，可选" },
        repeat_customers: { type: "number", description: "近 90 天复购客数，可选" },
        creator_spend: { type: "number", description: "达人探店月投入（元），可选" },
      },
      required: ["monthly_budget"],
      additionalProperties: false,
    },
    run: (args) => {
      const toNum = (value: unknown): number | null => {
        if (value === null || value === undefined) return null;
        const n = typeof value === "number" ? value : Number(value);
        return Number.isFinite(n) ? n : null;
      };
  
      const budget = toNum(args.monthly_budget) ?? 0;
      const avgTicket = toNum(args.avg_ticket);
      const costPerOrder = toNum(args.cost_per_order);
      const soldOrders = toNum(args.sold_orders);
      const redeemedOrders = toNum(args.redeemed_orders);
      const visited = toNum(args.visited_customers);
      const repeat = toNum(args.repeat_customers);
      const creatorSpend = toNum(args.creator_spend);
  
      const b = industry.benchmarks;
  
      const grossMarginRate = marginRate(avgTicket, costPerOrder);
      const redemptionRate = ratio(redeemedOrders, soldOrders);
      const repeatRate = ratio(repeat, visited);
      const coverage = MINIMUM_TOTAL > 0 ? budget / MINIMUM_TOTAL : 0;
      const creatorShare = creatorSpend !== null && budget > 0 ? creatorSpend / budget : null;
  
      /* 按行业 ROI 区间推算。注意：这里不叠加任何"优化系数"，
         属于保守口径 —— 系数留给后面的 simulate 引擎，工具只给事实区间。 */
      const gmvLow = Math.round(budget * b.roi.p50);
      const gmvHigh = Math.round(budget * b.roi.p75);
      const cacLow = b.cac.p75; // 越低越好，所以 p75 是成本的下限
      const cacHigh = b.cac.p50;
  
      const missing: string[] = [];
      if (grossMarginRate === null) missing.push("毛利率：缺「客单价」或「每单变动成本」");
      if (redemptionRate === null) missing.push("核销率：缺「售出团购单数」或「到店核销单数」");
      if (repeatRate === null) missing.push("复购率：缺「到店客数」或「复购客数」");
      if (creatorShare === null) missing.push("达人预算占比：缺「达人月投入」");
  
      return {
        grossMarginRate,
        redemptionRate,
        repeatRate,
        creatorShare,
        budget: {
          monthlyBudget: budget,
          minimumTotal: MINIMUM_TOTAL,
          coverage: Math.round(coverage * 100) / 100,
          coverageText:
            coverage >= 1
              ? "能覆盖 5 个渠道的最小有效投放额"
              : "覆盖不了 5 个渠道的最小有效投放额，建议只做 3 个主渠道",
        },
        projection: {
          isSimulated: true,
          basis: `月预算 × 行业 ROI 区间 ${b.roi.p50}-${b.roi.p75}${b.roi.unit}（保守口径，未叠加结构优化系数）`,
          gmvLow,
          gmvHigh,
          cacLow,
          cacHigh,
          visitsPer10kLow: Math.round(10000 / cacHigh),
          visitsPer10kHigh: Math.round(10000 / cacLow),
          sourceIds: ["src_industry_2026h1"],
          note: "以上全部为模拟推算，不是预测，也不能对外表述为收益承诺",
        },
        missing,
      };
    },
  };
  
  /* ==================== 工具 5：从备注里抽经营事实 ==================== */
  
  const extractSlotsFromNote: AgentTool = {
    name: "extract_slots_from_note",
    description:
      "从渠道备注这类自由文本里抽取结构化的经营事实（达人合作历史、直播频次、每周内容条数）。" +
      "这是规则解析，只在高置信时给值。返回的 unmatched 表示没认出来的字段 —— " +
      "遇到 unmatched 时你可以自己读原文判断，但必须注明是推断；也可以留空交给商家回答，" +
      "绝不许把它当成已确认事实。",
    parameters: {
      type: "object",
      properties: {
        creator_note: { type: "string", description: "「达人探店」渠道的备注原文，可选" },
        livestream_note: { type: "string", description: "「直播」渠道的备注原文，可选" },
        content_note: { type: "string", description: "「短视频自运营」渠道的备注原文，可选" },
      },
      required: [],
      additionalProperties: false,
    },
    run: (args) => {
      const makeChannel = (id: ChannelId, label: string, note: string) => ({
        id,
        label,
        monthlySpend: 0,
        note,
      });
  
      const channels = [
        makeChannel("creator", "达人探店", asString(args.creator_note)),
        makeChannel("livestream", "直播", asString(args.livestream_note)),
        makeChannel("content", "短视频自运营", asString(args.content_note)),
      ];
  
      /* 复用已有的纯函数，不重新写一套正则 —— 同一份规则只能有一个实现 */
      const slots = extractSlots({ ...merchant, channels });
      const matched = Object.keys(slots);
      const allFields = ["creatorHistory", "livestreamFreq", "weeklyContentCount"];
      const unmatched = allFields.filter((key) => !matched.includes(key));
  
      return {
        slots,
        matched,
        unmatched,
        note:
          matched.length === 0
            ? "三段备注都没认出可用信息，请让商家自己回答，或由你从原文推断并注明是推断"
            : `规则认出了 ${matched.join(" / ")}${
                unmatched.length > 0 ? `；没认出 ${unmatched.join(" / ")}，不要猜` : "；全部认出"
              }`,
      };
    },
  };
/* ==================== 注册表 ==================== */

/** 全部工具，按名字索引。模型只能调这里面有的 */
export const AGENT_TOOLS: ToolRegistry = {
    [getIndustryBenchmark.name]: getIndustryBenchmark,
    [getCompetitorScan.name]: getCompetitorScan,
    [getConsumerInsights.name]: getConsumerInsights,
    [calcMetrics.name]: calcMetrics,
    [extractSlotsFromNote.name]: extractSlotsFromNote,
  };

/* ==================== 对外工具函数 ==================== */

/** 把我们的工具转成模型能读的 tools 字段 */
export function toChatToolSpecs(registry: ToolRegistry = AGENT_TOOLS): ChatToolSpec[] {
  return Object.values(registry).map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: {
        type: tool.parameters.type,
        properties: tool.parameters.properties,
        required: tool.parameters.required ?? [],
        additionalProperties: tool.parameters.additionalProperties ?? false,
      },
    },
  }));
}

/** 按名字跑一把工具。名字不存在就直接报错，不静默失败 */
export async function runTool(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const tool = AGENT_TOOLS[name];
  if (!tool) {
    throw new Error(`没有叫「${name}」的工具，可用的是：${Object.keys(AGENT_TOOLS).join(" / ")}`);
  }
  return tool.run(args);
}