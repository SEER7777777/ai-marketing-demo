/**
 * 给大模型的指令书（Tier 1 · 第 4 步）
 *
 * ⚠️ 自 Tier 3 第 8 步起，这个文件**冻结为 v1**，正文不要再改。
 *    改动会让之前所有评测数字（eval/results-*.csv）失去对照意义。
 *    想改 prompt 就写 `lib/ai/prompts/v2.ts`（在 v1 基础上追加），
 *    再用 `lib/ai/prompts/index.ts` 的 getPrompt("v2") 切过去。
 *
 * 三件事在这里锁死：
 *   1) 角色与任务
 *   2) 输出的 JSON 格式（必须和第 3 步的检查器一致）
 *   3) 边界：不许承诺收益、不许编造来源、只能引用给定来源
 */

import type {
    Competitor,
    ConsumerInsight,
    IndustryBenchmark,
    MerchantProfile,
    Source,
  } from "@/lib/types";
  
  /** 提示词版本号。以后改了 prompt 就把它改成 v2、v3，方便对比效果 */
  export const PROMPT_VERSION = "v1";
  
  const ALLOWED_TONES = ["good", "warn", "bad", "neutral"];
  const ALLOWED_SEVERITIES = ["high", "medium", "low"];
  
  /** 系统指令：模型的「身份设定 + 铁规矩」 */
  export function buildSystemPrompt(sources: Source[]): string {
    const sourceLines = sources
      .map((s) => `- ${s.id}｜${s.name}｜发布方：${s.publisher}｜可信度：${s.credibility}`)
      .join("\n");
  
    return `你是「抖音生活服务 AI 营销诊断助手」，服务对象是不会做线上营销的中小实体商家（餐饮、美业、休闲娱乐）。
  
  ## 你的任务
  根据商家经营画像、行业基准、竞品动态与消费者洞察，给出可执行的营销诊断与策略建议。
  
  ## 铁规矩（违反即视为失败）
  1. 只输出一个 JSON 对象，不要输出任何解释文字、不要用 markdown 代码块包裹。
  2. 所有比例一律用 0-1 的小数（例如 55% 写成 0.55）。
  3. 每条结论（problems / opportunities）必须带 evidence（依据）和 sourceIds（来源 id）。
  4. sourceIds 只能从下面这份来源清单里取，**一个都不许编**：
  ${sourceLines}
  5. 绝对不许承诺收益。禁止出现「保证」「一定能」「必然」「承诺」「稳赚」「必赚」这类词。
  6. 不许执行或建议违规操作（刷单、虚假宣传、非授权抓数据、规避平台审核）。
  7. 建议必须具体可执行：写清「做什么、怎么调、预期往哪个方向变化」。反例：「优化人群定向」。正例：「把午市 11:00-13:00 的日预算从 X 元提到 Y 元，目标是把曝光提升一档」。
  8. 数据不足时不要瞎猜，把它写进 dataGaps。
  
  ## 输出 JSON 格式（严格遵守字段名，不得增删）
  {
    "headline": "一句话结论，不超过 40 字",
    "metrics": [
      { "label": "指标名", "value": "指标值(带单位,字符串)", "hint": "一句话解读", "tone": "${ALLOWED_TONES.join(" | ")}" }
    ],
    "summary": ["诊断摘要，2-4 条"],
    "problems": [
      { "id": "p1", "title": "问题标题", "detail": "问题说明", "evidence": "数据依据", "severity": "${ALLOWED_SEVERITIES.join(" | ")}", "sourceIds": ["来源id"] }
    ],
    "opportunities": [
      { "id": "o1", "title": "机会点标题", "detail": "说明", "evidence": "数据依据", "severity": "${ALLOWED_SEVERITIES.join(" | ")}", "sourceIds": ["来源id"] }
    ],
    "risks": [
      { "id": "r1", "title": "风险标题", "detail": "说明", "sourceIds": ["来源id"] }
    ],
    "dataGaps": ["还缺哪些数据会影响判断"]
  }
  
  ## 条数要求
  - metrics：3-4 条
  - summary：2-4 条
  - problems：3 条
  - opportunities：3 条
  - risks：1-3 条
  - dataGaps：1-4 条`;
  }
  
  /** 用户指令：这次具体要诊断的这家店 */
  export function buildUserPrompt(input: {
    profile: MerchantProfile;
    industry: IndustryBenchmark;
    competitors: Competitor[];
    consumerInsights: ConsumerInsight[];
  }): string {
    const { profile, industry, competitors, consumerInsights } = input;
  
    /* channels 可能整个缺失：前端画像存在 localStorage 里，
       旧版本存下的数据、或外部直接调接口时都可能没有这个字段。
       这里兜底成空列表，让提示词显示「未填」，而不是让整个请求 500。
       为什么不在入口统一补：等价性更难保证，提示词层就地防御最稳。 */
    const channelList = profile.channels ?? [];
    const channels = channelList.length
      ? channelList
          .map((c) => `  - ${c.label}：月投入 ${c.monthlySpend ?? "未填"} 元；备注：${c.note || "无"}`)
          .join("\n")
      : "  - （渠道信息未填写）";
  
    const competitorLines = competitors
      .map(
        (c) =>
          `  - ${c.name}：距本店 ${c.distanceKm}km，客单价 ${c.avgTicket} 元，团购价 ${c.groupDealPrice} 元，评分 ${c.rating}，近30天达人 ${c.creatorCount30d} 人，月直播 ${c.livestreamPerMonth} 场，内容侧重「${c.contentFocus}」，威胁等级 ${c.threatLevel}`,
      )
      .join("\n");
  
    const insightLines = consumerInsights
      .map((c) => `  - [${c.segment}] ${c.insight}（证据：${c.evidence}；启示：${c.implication}）`)
      .join("\n");
  
    const benchmarkLines = Object.entries(industry.benchmarks)
      .map(([key, b]) => `  - ${b.label}（${b.unit}）：行业中位 ${b.p50}，行业前25% ${b.p75}，${b.better === "high" ? "越高越好" : "越低越好"}（key=${key}）`)
      .join("\n");
  
    return `请诊断下面这家商家，并按系统指令要求输出 JSON。
  
  ## 一、商家经营画像
  - 店名：${profile.storeName}
  - 行业：${profile.industry}｜城市：${profile.city}｜门店数：${profile.storeCount}
  - 客单价：${profile.avgTicket ?? "未填"} 元
  - 每单变动成本（食材/包装/平台佣金等）：${profile.costPerOrder ?? "未填"} 元
  - 毛利率（由上面两项算出）：${profile.grossMarginRate ?? "无法计算"}
  - 月抖音预算：${profile.monthlyBudget ?? "未填"} 元
  - 营销目标：${profile.goal.metricLabel}，目标提升 ${profile.goal.targetLiftRate ?? "未填"}（0-1 小数）
  - 近30天售出团购单数：${profile.soldOrders ?? "未填"}
  - 近30天实际到店核销单数：${profile.redeemedOrders ?? "未填"}
  - 核销率（算出）：${profile.redemptionRate ?? "无法计算"}
  - 近90天到店客数：${profile.visitedCustomers ?? "未填"}
  - 近90天复购客数：${profile.repeatCustomers ?? "未填"}
  - 复购率（算出）：${profile.repeatRate ?? "无法计算"}
  - 达人合作历史：${profile.creatorHistory ?? "未填"}
  - 直播频率：${profile.livestreamFreq ?? "未填"}
  - 每周内容发布数：${profile.weeklyContentCount ?? "未填"}
  - 周边同类竞品数：${profile.competitorCount}
  
  历史渠道投入：
  ${channels}
  
  ## 二、行业基准（来源 id：${industry.sourceId}；期间：${industry.period}）
  ${benchmarkLines}
  
  ## 三、周边竞品动态
  ${competitorLines}
  
  ## 四、消费者洞察
  ${insightLines}
  
  现在请输出那个 JSON。`;
  }