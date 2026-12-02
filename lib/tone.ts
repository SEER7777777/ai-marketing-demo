import type { Severity, Tone } from "@/lib/types";

/** 再导出一次，这样别的文件从 @/lib/tone 或 @/lib/types 引入都可以 */
export type { Tone };

/**
 * 全站语义色只有 4 档：good=好 / warn=要注意 / bad=有风险 / neutral=中性。
 * 品牌红和灰阶走 globals.css 的 token，不在这里出现；分区色（蓝紫青靛）已废弃，
 * 分区一律用中性灰 + 留白，把彩色留给状态。
 */
export const toneBadge: Record<Tone, string> = {
  good: "bg-emerald-100 text-emerald-800",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-rose-100 text-rose-700",
  neutral: "bg-slate-100 text-slate-600",
};

export const toneBar: Record<Tone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-rose-500",
  neutral: "bg-slate-300",
};

export const toneValue: Record<Tone, string> = {
  good: "text-emerald-700",
  warn: "text-amber-700",
  bad: "text-rose-700",
  neutral: "text-slate-900",
};

/** 指标卡底色：无边框，状态靠底色一眼看出来 */
export const toneSurface: Record<Tone, string> = {
  good: "bg-emerald-50",
  warn: "bg-amber-50",
  bad: "bg-rose-50",
  neutral: "bg-slate-50",
};

/** 严重度/优先级 → 语义色：高=红，中=琥珀，低=中性 */
export const severityTone: Record<Severity, Tone> = {
  high: "bad",
  medium: "warn",
  low: "neutral",
};

/** 分数换算语义色：4 分以上算好，3 分以上要注意，其余算风险 */
export function toneFromScore(score: number): Tone {
  return score >= 4 ? "good" : score >= 3 ? "warn" : "bad";
}
