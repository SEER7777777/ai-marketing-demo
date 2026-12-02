/**
 * 全项目共用的数据结构定义（唯一的数据字典）。
 * 两条硬约定，后面每一步都遵守：
 * 1) 所有比例字段统一用 0-1 的小数（0.55 表示 55%），展示时才乘 100；
 * 2) AI 的输出必须是这里的结构化类型，不允许自由发挥。
 */

/** 渠道标识：内容 / 达人 / 直播 / 搜索 / 本地推 */
export type ChannelId = "content" | "creator" | "livestream" | "search" | "localpush";

/** 来源可信度，评分卡里的「数据置信度」会用到 */
export type Credibility = "high" | "medium" | "low";

/** 引用来源：每条关键建议都必须通过 sourceId 指到这里 */
export interface Source {
  id: string;
  name: string;
  publisher: string;
  type: "industry_report" | "platform_data" | "competitor_tracking" | "consumer_survey";
  publishedAt: string;
  credibility: Credibility;
  version: string;
  note?: string;
}

/** 历史渠道投入 */
export interface ChannelHistory {
  id: ChannelId;
  label: string;
  monthlySpend: number | null;
  note: string;
}

/** 营销目标 */
export interface MerchantGoal {
  metric: "gmv_redemption" | "new_customer" | "repeat_rate";
  metricLabel: string;
  targetLiftRate: number | null;
}

/** 商家经营画像：字段为 null 表示"商家没填"，会触发 AI 追问（第 5 步用） */
export interface MerchantProfile {
  storeName: string;
  industry: string;
  city: string;
  storeCount: number;
  avgTicket: number | null;
  /** 平均每单变动成本（元）：食材、包装、平台佣金等，由商家填写 */
  costPerOrder: number | null;
  /** 派生字段：由客单价和每单变动成本算出，不由商家填写 */
  grossMarginRate: number | null;
  monthlyBudget: number | null;
  goal: MerchantGoal;
  channels: ChannelHistory[];
  /** 近 30 天售出团购单数（商家填写） */
  soldOrders: number | null;
  /** 近 30 天实际到店核销单数（商家填写） */
  redeemedOrders: number | null;
  /** 近 90 天到店客数（商家填写） */
  visitedCustomers: number | null;
  /** 近 90 天复购客数（商家填写） */
  repeatCustomers: number | null;
  /**
    * 以下两个是「派生字段」：不由商家填写，而是由数量算出来。
    * 引擎、评分卡、诊断都读它们，所以增加数量输入不会影响任何计算逻辑。
    */
  redemptionRate: number | null;
  repeatRate: number | null;
  creatorHistory: "none" | "tried_few" | "ongoing" | null;
  livestreamFreq: "none" | "monthly" | "weekly" | null;
  weeklyContentCount: number | null;
  competitorCount: number;
}

/** 行业基准：p50 = 行业中位水平，p75 = 行业前 25% 水平 */
export interface BenchmarkPair {
  label: string;
  unit: string;
  p50: number;
  p75: number;
  /** better=high 表示越高越好；better=low 表示越低越好 */
  better: "high" | "low";
}

export interface IndustryBenchmark {
  industry: string;
  city: string;
  period: string;
  benchmarks: Record<string, BenchmarkPair>;
  sourceId: string;
}

/** 竞品动态 */
export interface Competitor {
  id: string;
  name: string;
  distanceKm: number;
  avgTicket: number;
  groupDealPrice: number;
  rating: number;
  creatorCount30d: number;
  livestreamPerMonth: number;
  contentFocus: string;
  threatLevel: "high" | "medium" | "low";
  sourceId: string;
}

/** 消费者洞察 */
export interface ConsumerInsight {
  id: string;
  segment: string;
  insight: string;
  evidence: string;
  implication: string;
  sourceId: string;
}

/** 可追问的槽位字段：只能从这三个里选，写错 TypeScript 会直接报错 */
export type SlotField = "creatorHistory" | "livestreamFreq" | "weeklyContentCount";

/** 缺失槽位定义：第 5 步 AI 追问的题库 */
export interface MissingSlot {
  field: SlotField;
  question: string;
  why: string;
  options: { label: string; value: string | number }[];
}

/** 严重程度 / 优先级 */
export type Severity = "high" | "medium" | "low";

/**
 * 指标白名单的键（唯一事实源在 lib/engine/metrics.ts 的 METRIC_KEYS）。
 *
 * 这里本地写一份联合类型，而不是从 metrics.ts import ——
 * metrics.ts 反过来要 import types.ts，互相 import 会形成循环依赖。
 * 两处的具体值由 lib/engine/metrics.ts 里的编译期断言保证一致
 * （见该文件的 METRIC_KEYS_SATISFIES_TYPES）。
 */
export type MetricKey =
  | "redemptionRate"
  | "repeatRate"
  | "creatorShare"
  | "goalFeasibility"
  | "monthlyBudget"
  | "targetLift"
  | "grossMarginRate";

/**
 * 结论分类标签：卡片上那个小灰字。
 *
 * 为什么要变成字段：原来前端用一张「finding.id → 分类」的映射表硬编码，
 * 规则版的 id（p_redemption）能查到，模型版返回 p1/o1 就全部退化成「诊断结论」。
 * 分类是结论自身的属性，应该跟着结论走，不该由展示层靠 id 猜。
 */
export type FindingCategory =
  | "预算结构"
  | "直播承接"
  | "到店转化"
  | "内容产能"
  | "新渠道"
  | "复购"
  | "搜索承接"
  | "客单价"
  | "其他";

export const FINDING_CATEGORIES: FindingCategory[] = [
  "预算结构",
  "直播承接",
  "到店转化",
  "内容产能",
  "新渠道",
  "复购",
  "搜索承接",
  "客单价",
  "其他",
];

/** 诊断结论（问题或机会点）：必须带依据和来源 */
export interface DiagnosisFinding {
  id: string;
  title: string;
  detail: string;
  evidence: string;
  severity: Severity;
  sourceIds: string[];
  /**
   * 卡片摘要：一句话说清「是什么」，控制在 40 字内。
   *
   * 为什么必须和 detail 分开：
   *   detail 是抽屉里的正文，模型版实测能写到 200+ 字；
   *   直接拿它当卡片摘要渲染，6 张卡就是一屏一千多字 —— 这是「模型版看着乱」的主因。
   *   规则版由引擎写死，模型版由 schema 限长，两条路都受约束。
   */
  summary?: string;
  /** 卡片上的分类标签；缺省时展示层退回「诊断结论」 */
  category?: FindingCategory;
  /** 这张卡该配哪个指标的主数字；不填则卡片不显示数字（不编） */
  metricKey?: MetricKey;
}

/** 风险提示 */
export interface DiagnosisRisk {
  id: string;
  title: string;
  detail: string;
  sourceIds: string[];
}

/** 诊断引擎的完整输出 */
export interface DiagnosisResult {
  headline: string;
  metrics: DiagnosisMetric[];
  summary: string[];
  problems: DiagnosisFinding[];
  opportunities: DiagnosisFinding[];
  risks: DiagnosisRisk[];
  dataGaps: string[];
  /**
   * 被 Top3 截掉的条数，只由规则版引擎填写。
   *
   * 【为什么需要这个字段】
   * 引擎的候选池可能多于 3 条（改一条规则、换一家店就会变），
   * 但页面只显示前 3。被截掉的条目此前是**完全无声消失**的 ——
   * 商家看到「最该先解决的 3 件事」会以为问题只有 3 个，
   * 而实际上还有 2 条已经算出来了，只是没地方显示。
   *
   * 【为什么设成可选】
   * 模型版（/api/diagnose、Agent 的 finish）由模型自己给 3 条，
   * 不存在"候选池被截断"这回事，也没有这个字段。
   * 设成必填会让 lib/ai/schema.ts 的校验直接判模型版失败 ——
   * 那是拿规则版的概念去要求模型版，两头都不成立。
   */
  omitted?: {
    problems: number;
    opportunities: number;
  };
}

/** 策略建议（每个渠道一条） */
export interface StrategyItem {
  id: string;
  channelId: ChannelId;
  title: string;
  action: string;
  rationale: string;
  expectedEffect: string;
  priority: Severity;
  sourceIds: string[];
}

/** 单渠道的预算分配 */
export interface BudgetAllocation {
  channelId: ChannelId;
  label: string;
  ratio: number;
  amount: number;
  currentSpend: number;
  delta: number;
  reason: string;
}

/** 预算方案 */
export interface BudgetPlan {
  monthlyBudget: number;
  allocations: BudgetAllocation[];
  notes: string[];
}

/** 评分维度键名 */
export type ScoreKey =
  | "goalFit"
  | "budgetFeasibility"
  | "expectedRoi"
  | "differentiation"
  | "executionEase"
  | "dataConfidence"
  | "complianceRisk";

/** 单个维度得分：必须能解释为什么扣分、缺哪些数据 */
export interface ScoreItem {
  key: ScoreKey;
  label: string;
  weight: number;
  score: number;
  reason: string;
  deductions: string[];
  missingData: string[];
  sourceIds: string[];
}

/** 评分卡整体结果 */
export interface ScoreCardResult {
  items: ScoreItem[];
  totalScore: number;
  totalPercent: number;
  grade: string;
  confidence: {
    level: "high" | "medium" | "low";
    label: string;
    percent: number;
    reason: string;
  };
}

/** 模拟区间中的单个指标 */
export interface SimulationMetric {
  key: string;
  label: string;
  unit: string;
  low: number;
  high: number;
  basis: string;
  sourceIds: string[];
}

/** 模拟可行性结果：必须带"模拟"标记与免责说明 */
export interface SimulationResult {
  isSimulated: boolean;
  disclaimer: string;
  metrics: SimulationMetric[];
  goalAssessment: { achievable: boolean; text: string };
  assumptions: string[];
}

/** 行动项 */
export interface ActionItem {
  id: string;
  title: string;
  detail: string;
  /** 为什么这么做（来自策略建议），可选 */
  rationale?: string;
  /** 预期往哪个方向变化（不承诺收益），可选 */
  expectedEffect?: string;
  owner: string;
  timeframe: string;
  priority: Severity;
  sourceIds: string[];
}

/** 语义色：好 / 注意 / 风险 / 中性（全站只用这 4 种） */
export type Tone = "good" | "warn" | "bad" | "neutral";

/** 诊断摘要区的关键指标卡 */
export interface DiagnosisMetric {
  label: string;
  value: string;
  hint: string;
  tone: Tone;
}
