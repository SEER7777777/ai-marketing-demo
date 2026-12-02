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
 */
export function withDerivedRates(profile: MerchantProfile): MerchantProfile {
  return {
    ...profile,
    redemptionRate: ratio(profile.redeemedOrders, profile.soldOrders),
    repeatRate: ratio(profile.repeatCustomers, profile.visitedCustomers),
    grossMarginRate: marginRate(profile.avgTicket, profile.costPerOrder),
  };
}
