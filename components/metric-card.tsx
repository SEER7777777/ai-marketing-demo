"use client";

import { toneSurface, toneValue, type Tone } from "@/lib/tone";
import { cn } from "@/lib/utils";

/** 指标卡：一眼看到结论数字。无边框，状态靠底色，数字等宽。 */
export function MetricCard({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
}) {
  return (
    <div className={cn("rounded-md px-3 py-2.5", toneSurface[tone])}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cn("mt-0.5 text-2xl leading-tight font-semibold tabular-nums", toneValue[tone])}>
        {value}
      </div>
      {hint ? <div className="mt-1 text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}
