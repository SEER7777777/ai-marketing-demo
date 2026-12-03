import type { MerchantProfile } from "@/lib/types";

/**
 * 由数量算比例。分母缺失或为 0 时返回 null（= 未填写），
 * 而不是返回 0 或 NaN —— 因为"没填"和"确实是 0%"是两件事。
 */
export function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null) return null;
  if (denominator <= 0) return null;
  return numerator / denominator;
}

/** 毛利率 =（每单收入 − 每单变动成本）÷ 每单收入 */
export function marginRate(
  avgTicket: number | null,
  costPerOrder: number | null,
): number | null {
  if (avgTicket === null || costPerOrder === null) return null;
  if (avgTicket <= 0) return null;
  return (avgTicket - costPerOrder) / avgTicket;
}

/**
 * 把「商家填的数量」换算成引擎需要的派生字段。
 * 关键点：引擎读到的 profile 形状完全没变，所以 diagnose / score / simulate 一行都不用改。
 *
 * 同时做一次**入口兜底**：`channels` 缺失时补成空数组。
 * 为什么必须在这里补：下游 `diagnose.ts` / `metrics.ts` / `score.ts` 都在
 * `profile.channels.reduce(...)` 和 `.map(...)` 上直接调用，少这个字段就是 500，
 * 前端只会看到一行 "Unexpected token '<'"，排查成本极高。
 * 补成空数组而不是报错：渠道没填是**合法的业务状态**（商家还没配渠道），
 * 应该由各引擎按"未填写"处理，不该让整个诊断挂掉。
 */
export function withDerivedRates(profile: MerchantProfile): MerchantProfile {
  return {
    ...profile,
    channels: profile.channels ?? [],
    redemptionRate: ratio(profile.redeemedOrders, profile.soldOrders),
    repeatRate: ratio(profile.repeatCustomers, profile.visitedCustomers),
    grossMarginRate: marginRate(profile.avgTicket, profile.costPerOrder),
  };
}
