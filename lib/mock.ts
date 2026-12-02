import merchantJson from "@/mock/merchant.json";
import industryJson from "@/mock/industry.json";
import competitorJson from "@/mock/competitor.json";
import consumerJson from "@/mock/consumer.json";
import sourcesJson from "@/mock/sources.json";

import type {
  Competitor,
  ConsumerInsight,
  IndustryBenchmark,
  MerchantProfile,
  Source,
} from "@/lib/types";

/**
 * JSON 被 TypeScript 读取时只会推断成比较宽泛的类型（比如把 "creator" 当成普通字符串），
 * 所以这里用 as 明确标明它符合我们的类型定义。
 * 代价是：字段名写错 TS 不会报错 —— 所以第 2 步要用页面自检来核对数据。
 */
export const merchant = merchantJson as MerchantProfile;
export const industry = industryJson as IndustryBenchmark;
export const competitors = (competitorJson as { competitors: Competitor[] }).competitors;
export const consumerInsights = (consumerJson as { insights: ConsumerInsight[] }).insights;
export const sources = (sourcesJson as { sources: Source[] }).sources;

/** 按 id 查来源：右栏溯源和「引用来源」都走这里 */
export function getSource(id: string): Source | undefined {
  return sources.find((s) => s.id === id);
}
