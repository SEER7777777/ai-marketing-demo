import { competitors, industry } from "@/lib/mock";
import type {
  DiagnosisFinding,
  DiagnosisMetric,
  DiagnosisResult,
  DiagnosisRisk,
  MerchantProfile,
} from "@/lib/types";
import { buildDefaultMetrics } from "@/lib/engine/metrics";
import { num } from "@/lib/engine/safe";
import {
  calcChannelRoleShares,
  severityFromBenchmark,
  severityFromChannelMix,
  severityFromCreatorShare,
  severityFromLivestreamFreq,
  topBySeverity,
} from "@/lib/severity";

const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;
const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;
const fmtUnit = (value: number, unit: string) =>
  unit === "%" ? pct(value) : `${value} ${unit}`;

/**
 * 诊断引擎：纯函数，输入商家数据，输出结构化结论。
 * 关键设计：所有结论都必须能落到「一个具体数字 + 一个来源」上，
 * 不允许出现「建议加强内容运营」这种没法验证的废话。
 */
export function diagnose(profile: MerchantProfile): DiagnosisResult {
  const totalSpend = profile.channels.reduce((sum, c) => sum + (c.monthlySpend ?? 0), 0);
  const spendOf = (id: string) => profile.channels.find((c) => c.id === id)?.monthlySpend ?? 0;
  const shareOf = (id: string) => (totalSpend > 0 ? spendOf(id) / totalSpend : 0);

  const creatorShare = shareOf("creator");
  const b = industry.benchmarks;
  const lift = num(profile.goal.targetLiftRate);
  const avgTicket = num(profile.avgTicket);

  /* 种草端与承接端的预算配比，用于判断「拉来的流量有没有钱去接」 */
  const roleShares = calcChannelRoleShares(profile.channels);

  const topCreatorCompetitor = [...competitors].sort(
    (x, y) => y.creatorCount30d - x.creatorCount30d,
  )[0];
  const avgCreatorCount = Math.round(
    competitors.reduce((sum, c) => sum + c.creatorCount30d, 0) / competitors.length,
  );
  const avgLivestream =
    competitors.reduce((sum, c) => sum + c.livestreamPerMonth, 0) / competitors.length;

  // ---------------- 关键问题候选池（先全生成，再按严重度取 Top3） ----------------
  const problems: DiagnosisFinding[] = [];

  if (creatorShare >= 0.35) {
    problems.push({
      id: "p_creator_dependency",
      title: `达人探店吃掉了 ${pct(creatorShare)}的预算，太集中了`,
      /* summary 只写「是什么」给卡片看；detail 是抽屉里的正文，两句话分工不同 */
      summary: `每月 ${money(spendOf("creator"))} 集中投给达人，其他渠道没有兜底。`,
      category: "预算结构",
      metricKey: "creatorShare",
      detail: `每月 ${money(spendOf("creator"))} 投向达人探店。达人内容表现波动大，一旦爆款断档，GMV 没有其他渠道兜底。`,
      evidence: `行业探店达人单条成本中位 ${fmtUnit(b.creatorCostPerPost.p50, b.creatorCostPerPost.unit)}、前 25% 水平 ${fmtUnit(b.creatorCostPerPost.p75, b.creatorCostPerPost.unit)}；同商圈 3 家竞品平均每月合作 ${avgCreatorCount} 位达人，最高的是 ${topCreatorCompetitor.name}（${topCreatorCompetitor.creatorCount30d} 位）。`,
      severity: severityFromCreatorShare(creatorShare),
      sourceIds: ["src_platform_data", "src_creator_benchmark", "src_competitor_tracking"],
    });
  }

  /*
   * 渠道结构失衡：种草端（达人+内容）压倒承接端（直播+搜索+本地推）。
   *
   * 这条和上面那条「达人占比过高」不是重复：
   *   - 达人占比看的是「单一渠道是否太重」，只盯 creator 一个 id；
   *   - 这条看的是「拉新和承接两端是否配比失衡」，是把 5 个渠道分成两组比。
   * 一家店可能达人只占 30%（不触发上一条），但种草端合计 75%、承接端只有 25%，
   * 结构上仍然是「拼命拉人、没人接」。
   */
  const mixSeverity = severityFromChannelMix(roleShares);
  if (mixSeverity !== "low") {
    problems.push({
      id: "p_channel_mix",
      title: `种草端占了 ${pct(roleShares.acquisition)}的预算，承接端只有 ${pct(
        roleShares.conversion,
      )}`,
      summary: `拉新和承接差 ${Math.round(
        (roleShares.acquisition - roleShares.conversion) * 100,
      )} 个百分点，人拉来了没预算接。`,
      category: "预算结构",
      metricKey: "monthlyBudget",
      detail: `达人探店与短视频自运营合计占 ${pct(
        roleShares.acquisition,
      )}，直播、搜索与团购卡、本地推合计只占 ${pct(
        roleShares.conversion,
      )}。种草负责让人知道你，承接负责让知道的人下单核销；两端配比差太多时，前面拉来的流量会在最后一步流失。`,
      evidence: `按渠道投入拆分：种草端（达人探店 ${money(spendOf("creator"))}、短视频自运营 ${money(
        spendOf("content"),
      )}）合计 ${pct(roleShares.acquisition)}；承接端（直播 ${money(spendOf("livestream"))}、搜索与团购卡 ${money(
        spendOf("search"),
      )}、本地推 ${money(spendOf("localpush"))}）合计 ${pct(roleShares.conversion)}。`,
      severity: mixSeverity,
      sourceIds: ["src_platform_data", "src_industry_2026h1"],
    });
  }

  if (profile.livestreamFreq !== "weekly") {
    problems.push({
      id: "p_livestream_gap",
      title: "直播开得太少，拉来的流量承接不住",
      summary: `直播月投入 ${money(spendOf("livestream"))}，档期不固定，流量接不住。`,
      category: "直播承接",
      metricKey: "goalFeasibility",
      detail: `直播月投入 ${money(spendOf("livestream"))}，频次${
        profile.livestreamFreq === null
          ? "尚未填写"
          : profile.livestreamFreq === "none"
            ? "为零"
            : "为每月 1-3 场"
      }。直播间是核销转化效率较高的承接场景，频次不足会让前面拉来的流量流失。`,
      evidence: `${topCreatorCompetitor.name} 每月直播 ${topCreatorCompetitor.livestreamPerMonth} 场，为同商圈最高；3 家竞品平均每月 ${avgLivestream.toFixed(1)} 场。`,
      severity: severityFromLivestreamFreq(profile.livestreamFreq),
      sourceIds: ["src_competitor_tracking", "src_platform_data"],
    });
  }

  /*
   * 触发条件必须是「有值 且 未进前 25%」，不能写 (rate ?? 0) < p75。
   *
   * 原来的写法把 null 当成 0，于是商家没填核销率时规则照样触发，
   * 标题还会渲染成「核销率 0% 未进入行业前 25%」——
   * 凭空给商家报了一个他从来没填过的数字。这不是「判断错了」，
   * 是编造了一条不存在的业务事实，比档位判错严重得多。
   *
   * 缺数据该做的是写进 dataGaps（下面已经在做），而不是伪造一条结论。
   */
  if (
    profile.redemptionRate !== null &&
    profile.redemptionRate !== undefined &&
    profile.redemptionRate < b.redemptionRate.p75
  ) {
    problems.push({
      id: "p_redemption",
      title: `核销率 ${pct(profile.redemptionRate)} 未进入行业前 25%`,
      summary: `约 ${pct(1 - profile.redemptionRate)} 的成交没有到店核销。`,
      category: "到店转化",
      metricKey: "redemptionRate",
      detail: `核销率决定投放出去的钱有多少真正变成到店生意，当前有约 ${pct(
        1 - profile.redemptionRate,
      )} 的成交未到店核销。`,
      evidence: `行业核销率中位 ${pct(b.redemptionRate.p50)}、前 25% 水平 ${pct(b.redemptionRate.p75)}。`,
      severity: severityFromBenchmark(profile.redemptionRate, b.redemptionRate),
      sourceIds: ["src_industry_2026h1", "src_platform_data"],
    });
  }

  /*
   * 触发上限用 p75，不是 p50。
   *
   * 原来写的是 < p50，但按 severity 的口径「低于 p50 = high」，
   * 这条规则的 medium 分支就成了永远走不到的死代码 —— 一条规则只能产出 high，
   * 正是「所有问题挤在 high」的来源之一。
   * 放宽到「未进入前 25% 就算问题」，medium 才有意义：
   *   低于 p50 → high；p50 ~ p75 → medium；达到 p75 → 不列为问题。
   */
  /*
   * 同上的问题：写 (count ?? 0) < p75 会把未填写当成「0 条/周」，
   * 于是报出「自有内容产能不足」，而商家实际可能是没填。
   * 现在要求必须有值才判断。
   */
  if (
    profile.weeklyContentCount !== null &&
    profile.weeklyContentCount !== undefined &&
    profile.weeklyContentCount < b.contentWeeklyPosts.p75
  ) {
    problems.push({
      id: "p_content_capacity",
      title: "自己拍的视频太少，只能花钱找人拍",
      summary: "自有内容产能不足，只能靠付费达人补量。",
      category: "内容产能",
      metricKey: "targetLift",
      detail: `门店账号每周产出 ${profile.weeklyContentCount} 条。自有内容不足，就只能靠付费达人补量，单条成本会被推高。`,
      evidence: `行业每周内容条数中位 ${fmtUnit(b.contentWeeklyPosts.p50, b.contentWeeklyPosts.unit)}、前 25% 水平 ${fmtUnit(b.contentWeeklyPosts.p75, b.contentWeeklyPosts.unit)}。`,
      severity: severityFromBenchmark(profile.weeklyContentCount, b.contentWeeklyPosts),
      sourceIds: ["src_industry_2026h1", "src_consumer_survey"],
    });
  }

  const problemsTop3 = topBySeverity(problems, 3);
  /* 被截掉的条数，供页面提示「还有 N 条没显示」，不再无声消失 */
  const omittedProblems = Math.max(0, problems.length - problemsTop3.length);

  // ---------------- 机会点候选池 ----------------
  const opportunities: DiagnosisFinding[] = [];

  if (spendOf("localpush") === 0) {
    opportunities.push({
      id: "o_localpush_untapped",
      title: "本地推一点没投，这是同行还没占的位子",
      summary: "本地推投入为 0，可以用很小预算先测出成本。",
      category: "新渠道",
      metricKey: "monthlyBudget",
      detail:
        "本地推按人群和地理定向，适合承接已有的团购套餐做精准放量。从 0 起步可以用很小预算先测出单成本和核销率。",
      evidence: `行业本地推千次曝光成本 中位 ${fmtUnit(b.localPushCpm.p50, b.localPushCpm.unit)}、前 25% 水平 ${fmtUnit(b.localPushCpm.p75, b.localPushCpm.unit)}（越低越好）；当前本地推投入为 0。`,
      severity: "high",
      sourceIds: ["src_industry_2026h1", "src_platform_data"],
    });
  }

  /*
   * 复购率也有同样的伪造风险：写 (rate ?? 0) >= p50 时，
   * null 会被当成 0，0 永远不 >= p50，所以这条不会误触发。
   * 但仍然要求必须有值 —— 因为「复购率 0% 高于中位」这种话一旦成立，
   * 就是把未填写包装成真实数据，只是这次恰好没触发而已。
   */
  if (
    profile.repeatRate !== null &&
    profile.repeatRate !== undefined &&
    profile.repeatRate >= b.repeatRate.p50
  ) {
    opportunities.push({
      id: "o_repeat_base",
      title: `复购率 ${pct(profile.repeatRate)} 高于行业中位，有做二次触达的基础`,
      summary: `复购率 ${pct(profile.repeatRate)} 高于中位，缺的是首月触达。`,
      category: "复购",
      metricKey: "repeatRate",
      detail:
        "已经有相对健康的复购基础，继续拉新的性价比低于把已到店客人叫回来。缺的是首月触达动作。",
      evidence: `行业 90 天复购率中位 ${pct(b.repeatRate.p50)}、前 25% 水平 ${pct(
        b.repeatRate.p75,
      )}；消费者调研显示首次到店后 30 天内无触达是复购流失的主要区间。`,
      severity: "high",
      sourceIds: ["src_industry_2026h1", "src_consumer_survey"],
    });
  }

  if (spendOf("search") <= 0.1 * Math.max(totalSpend, 1)) {
    opportunities.push({
      id: "o_search_gap",
      title: "搜索和团购卡信息没填全，周末客人正好在这儿找你",
      summary: `搜索与团购卡只占预算 ${pct(shareOf("search"))}，信息没填全。`,
      category: "搜索承接",
      metricKey: "monthlyBudget",
      detail:
        "搜索和团购卡承接的是「已经想吃烤肉」的高意愿客人，转化成本通常低于内容种草。当前只挂了基础套餐。",
      evidence: `当前搜索与团购卡投入 ${money(spendOf("search"))}，占预算 ${pct(
        shareOf("search"),
      )}；消费者调研显示周末午市搜索来源占比高于工作日 12 个百分点。`,
      severity: "medium",
      sourceIds: ["src_consumer_survey", "src_platform_data"],
    });
  }

  if (avgTicket > b.avgTicket.p50 && avgTicket <= b.avgTicket.p75) {
    opportunities.push({
      id: "o_price_band",
      title: `客单价 ${money(avgTicket)} 还能往上走一点，试试双人套餐`,
      summary: `客单价 ${money(avgTicket)} 有上探空间，可用双人套餐做锚点。`,
      category: "客单价",
      metricKey: "grossMarginRate",
      detail:
        "客单价处在行业中位以上，适合用 168-198 元双人套餐做价格锚点，带动更高的核销金额。",
      evidence: `行业客单价中位 ${fmtUnit(b.avgTicket.p50, b.avgTicket.unit)}、前 25% 水平 ${fmtUnit(
        b.avgTicket.p75,
        b.avgTicket.unit,
      )}；消费者调研显示 58% 的成交发生在 150-200 元价格带。`,
      severity: "medium",
      sourceIds: ["src_industry_2026h1", "src_consumer_survey"],
    });
  }

  const opportunitiesTop3 = topBySeverity(opportunities, 3);
  const omittedOpportunities = Math.max(0, opportunities.length - opportunitiesTop3.length);

  // ---------------- 风险提示 ----------------
  const risks: DiagnosisRisk[] = [
    {
      id: "r_data_quality",
      title: "有些数据是模拟的或你自己报的，结论会有偏差",
      detail: `${industry.period} 的行业基准为模拟数据；竞品动态来自公开可见内容统计，存在滞后；商家经营数据为自报口径，未经平台校验。`,
      sourceIds: ["src_industry_2026h1", "src_competitor_tracking", "src_platform_data"],
    },
    {
      id: "r_creator_cost",
      title: "达人内容一旦效果不好，当月的获客成本会变贵",
      detail: `按单条成本中位 ${fmtUnit(
        b.creatorCostPerPost.p50,
        b.creatorCostPerPost.unit,
      )} 估算，达人档期或内容质量波动会明显影响当月的单次获客成本。建议按单条核销效果决定是否续投。`,
      sourceIds: ["src_creator_benchmark", "src_competitor_tracking"],
    },
  ];

  if (lift >= 0.15) {
    risks.push({
      id: "r_goal_aggressive",
      title: `目标核销成交额 提升 ${pct(lift)} 定得有点高`,
      detail:
        "在现有渠道结构下，一个月内达成该目标需要同时改善内容、直播和承接环节。建议拆成 2-3 个阶段目标，先看首月核销率是否改善。",
      sourceIds: ["src_platform_data", "src_industry_2026h1"],
    });
  }

  // ---------------- 数据不足说明 ----------------
  const missingLabels: string[] = [];
  if (profile.creatorHistory === null) missingLabels.push("达人合作历史");
  if (profile.livestreamFreq === null) missingLabels.push("直播频次");
  if (profile.weeklyContentCount === null) missingLabels.push("每周内容条数");

  const dataGaps: string[] = [];
  if (missingLabels.length > 0) {
    dataGaps.push(
      `${missingLabels.join(" / ")} 未填写，涉及这些字段的结论置信度已下调。`,
    );
  }
  dataGaps.push("行业基准为模拟数据，仅用于演示对比，不代表真实行业水平。");
  dataGaps.push("竞品数据基于公开可见内容统计，可能存在滞后与遗漏。");
  dataGaps.push("商家经营数据为自报口径，核销率与复购率的计算方式未经验证。");

  // ---------------- 摘要 ----------------
  // 指标卡统一由 lib/engine/metrics.ts 产出，Agent 版也读同一份，保证两版数值一致
  const metrics: DiagnosisMetric[] = buildDefaultMetrics(profile);

  const summary = [
    `核销率 ${profile.redemptionRate === null ? "未填写" : pct(profile.redemptionRate)}：${
      profile.redemptionRate === null
        ? "缺少该值，无法判断"
        : profile.redemptionRate >= b.redemptionRate.p75
          ? "已进入行业前 25%"
          : `行业中位为 ${pct(b.redemptionRate.p50)}，前 25% 为 ${pct(b.redemptionRate.p75)}`
    }`,
    `复购率 ${profile.repeatRate === null ? "未填写" : pct(profile.repeatRate)}：${
      profile.repeatRate === null
        ? "缺少该值，无法判断"
        : profile.repeatRate >= b.repeatRate.p75
          ? "已进入行业前 25%"
          : `行业中位为 ${pct(b.repeatRate.p50)}，前 25% 为 ${pct(b.repeatRate.p75)}`
    }`,
    `预算结构：达人 ${pct(creatorShare)} / 直播 ${pct(shareOf("livestream"))} / 内容 ${pct(
      shareOf("content"),
    )} / 搜索与团购卡 ${pct(shareOf("search"))} / 本地推 ${pct(shareOf("localpush"))}`,
  ];

  /*
   * headline 以前是一句写死的话：「核销和老客回头都算中上水平」。
   *
   * 问题：换一家店就变成假话。核销率 20% 的商户也会看到「算中上水平」，
   * 而页面上方的指标卡明明写着 20% —— 同一屏自相矛盾，商家会先不信整份报告。
   * 这不是措辞问题，是把一句文案当成了业务结论。
   *
   * 现在按真实数据算：分别判断两个指标相对中位的位置，再拼一句话。
   * 缺值时说明缺值，不猜。
   */
  const aboveMedianLabel = (value: number | null, p50: number) => {
    if (value === null || value === undefined) return null;
    return value >= p50;
  };

  const redemptionAbove = aboveMedianLabel(profile.redemptionRate, b.redemptionRate.p50);
  const repeatAbove = aboveMedianLabel(profile.repeatRate, b.repeatRate.p50);

  /* 优先讲最该先动手的那条问题，而不是先夸两句 */
  const headlineProblem = problemsTop3[0];

  const headline = [
    `${profile.city}这家店`,
    redemptionAbove === null
      ? "核销率未填写"
      : redemptionAbove
        ? `核销率 ${pct(profile.redemptionRate ?? 0)} 高于行业中位`
        : `核销率 ${pct(profile.redemptionRate ?? 0)} 低于行业中位`,
    repeatAbove === null
      ? "复购率未填写"
      : repeatAbove
        ? `复购率 ${pct(profile.repeatRate ?? 0)} 高于行业中位`
        : `复购率 ${pct(profile.repeatRate ?? 0)} 低于行业中位`,
    headlineProblem ? `当前最该处理的是「${headlineProblem.title}」` : "暂未发现需要优先处理的问题",
  ].join("；");

  return {
    headline,
    metrics,
    summary,
    problems: problemsTop3,
    opportunities: opportunitiesTop3,
    risks,
    dataGaps,
    omitted: { problems: omittedProblems, opportunities: omittedOpportunities },
  };
}

  /** 统计每条来源被引用了几次（右栏展示用） */
  export function countCitations(result: DiagnosisResult): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const item of [...result.problems, ...result.opportunities, ...result.risks]) {
      for (const id of item.sourceIds) {
        counts[id] = (counts[id] ?? 0) + 1;
      }
    }
    return counts;
  }