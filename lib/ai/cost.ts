/**
 * 成本估算（Tier 3 · 第 12 步）
 *
 * 为什么要单独一个文件：价格是"外部事实"，不是"业务逻辑"。
 * 它会变、它有来源、它需要被核对。混在组件里，半年后没人知道那个 0.0002 是哪来的。
 */

/* ==================== 一、价格表 ==================== */

/** 这张表是哪天抄的。价格变了要改这里，面试也会被问"你按什么价算的" */
export const PRICE_TABLE_DATE = "2026-11-15";

/** 价格来源，写进注释，别只写"官方" */
export const PRICE_SOURCE_URL = "https://api-docs.deepseek.com/quick_start/pricing";

export interface ModelPrice {
  currency: "CNY";
  /** 输入 token（未命中缓存），每百万 token 单价 */
  inputMissPerM: number;
  /** 输入 token（命中上下文缓存），每百万 token 单价 */
  inputHitPerM: number;
  /** 输出 token，每百万 token 单价 */
  outputPerM: number;
}

/**
 * 没有配价格的模型，一律返回 null（UI 显示"未配置"），绝不返回 0。
 * 返回 0 会让面板显示"本次花费 ¥0.0000"，看起来像免费——这是最坏的一种错。
 */
/**
 * 价格来源：官方定价页，抄表日期见 PRICE_TABLE_DATE。
 * 单位：元 / 百万 tokens。
 *
 * 官方分「高峰 / 空闲」两档（空闲是高峰的一半），但模型返回的 usage 里
 * 没有时段字段，我们无法判断某次调用落在哪一档。这里统一填**高峰价**：
 * 面板显示的是上界，实际账单只会更低——宁可高估，不可低估。
 */
export const PRICE_TABLE: Record<string, ModelPrice> = {
  // deepseek-flash：高峰价 命中 0.04 / 未命中 2 / 输出 8（空闲分别为 0.02 / 1 / 4）
  "deepseek-flash": { currency: "CNY", inputMissPerM: 2, inputHitPerM: 0.04, outputPerM: 8 },
  // 旧模型名仍可调用，按 Flash 价计费，留一条兜底，免得改名后面板突然"未配置"
  "deepseek-v4-flash": { currency: "CNY", inputMissPerM: 2, inputHitPerM: 0.04, outputPerM: 8 },
};

/* ==================== 二、把两种 usage 统一成一种 ==================== */

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  /** 输入里命中缓存的部分，没有就是 0 */
  cacheHitTokens: number;
}

/**
 * 为什么需要这个函数：项目里 usage 有两种形状。
 *   /api/diagnose 返回的是模型原始 usage：prompt_tokens / completion_tokens / prompt_cache_hit_tokens
 *   Agent 版返回的是 AgentUsage：promptTokens / completionTokens / cacheHitTokens
 * 不统一，成本面板就得写两套算法，然后两套慢慢算出不同的数。
 */
export function normalizeUsage(raw: unknown): TokenUsage | null {
  if (!raw || typeof raw !== "object") return null;

  const o = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

  const promptTokens = num(o.prompt_tokens) ?? num(o.promptTokens);
  const completionTokens = num(o.completion_tokens) ?? num(o.completionTokens);
  if (promptTokens === undefined && completionTokens === undefined) return null;

  const prompt = promptTokens ?? 0;
  const cacheHit = Math.min(num(o.prompt_cache_hit_tokens) ?? num(o.cacheHitTokens) ?? 0, prompt);

  return { promptTokens: prompt, completionTokens: completionTokens ?? 0, cacheHitTokens: cacheHit };
}

/* ==================== 三、算钱 ==================== */

export interface CostEstimate {
  model: string;
  costCny: number;
  /** 输入里没命中缓存的部分（按贵的价算） */
  inputMissTokens: number;
  /** 输入里命中缓存的部分（按便宜的价算） */
  inputHitTokens: number;
}

export function estimateCost(model: string, usage: TokenUsage | null): CostEstimate | null {
  if (!usage) return null;

  const price = PRICE_TABLE[model];
  if (!price) return null;

  const hit = Math.min(usage.cacheHitTokens, usage.promptTokens);
  const miss = usage.promptTokens - hit;

  const costCny =
    (miss / 1_000_000) * price.inputMissPerM +
    (hit / 1_000_000) * price.inputHitPerM +
    (usage.completionTokens / 1_000_000) * price.outputPerM;

  return { model, costCny, inputMissTokens: miss, inputHitTokens: hit };
}

/* ==================== 四、累加 ==================== */

export interface CostSummary {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  costCny: number;
  /** 有几次调用因为没配价格而算不出来，UI 要如实显示 */
  unpricedCalls: number;
}

export const EMPTY_SUMMARY: CostSummary = {
  calls: 0,
  promptTokens: 0,
  completionTokens: 0,
  cacheHitTokens: 0,
  costCny: 0,
  unpricedCalls: 0,
};

export function addToSummary(prev: CostSummary, usage: TokenUsage | null, estimate: CostEstimate | null): CostSummary {
  if (!usage) return prev;

  return {
    calls: prev.calls + 1,
    promptTokens: prev.promptTokens + usage.promptTokens,
    completionTokens: prev.completionTokens + usage.completionTokens,
    cacheHitTokens: prev.cacheHitTokens + usage.cacheHitTokens,
    costCny: prev.costCny + (estimate?.costCny ?? 0),
    unpricedCalls: prev.unpricedCalls + (estimate ? 0 : 1),
  };
}

/** 钱太小的时候固定 4 位会显示成 0.0000，所以小金额用 6 位 */
export function formatCny(amount: number): string {
  if (amount === 0) return "¥0";
  if (amount < 0.01) return `¥${amount.toFixed(6)}`;
  return `¥${amount.toFixed(4)}`;
}