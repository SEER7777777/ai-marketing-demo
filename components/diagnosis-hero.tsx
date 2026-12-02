"use client";

/**
 * Hero 区：商户打开页面第一眼看到的东西
 *
 * 三样：
 *   1) 一句话结论（他现在什么状况）
 *   2) 四个关键指标（严不严重）
 *   3) 诊断可信度（这份结论有多可靠）
 *
 * 第 3 样是从评分卡里提出来的：结论和可信度必须同屏，
 * 只给数字不给「我有多可信」，等于医生只报检查结果不说做了几项检查。
 */

import { Sparkles } from "lucide-react";
import { MetricCard } from "@/components/metric-card";
import { cn } from "@/lib/utils";
import type { DiagnosisResult, ScoreCardResult } from "@/lib/types";

export function DiagnosisHero({
  diagnosis,
  confidence,
  budgetUnset = false,
}: {
  diagnosis: DiagnosisResult;
  confidence?: ScoreCardResult["confidence"];
  /** 月预算没填时为 true：只用来加一句口径说明，不参与任何计算 */
  budgetUnset?: boolean;
}) {
  const confidenceClass = !confidence
    ? ""
    : confidence.level === "high"
      ? "bg-emerald-50 text-emerald-800"
      : confidence.level === "medium"
        ? "bg-amber-50 text-amber-800"
        : "bg-rose-50 text-rose-800";

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
        <h2 className="text-base font-semibold leading-snug text-slate-900 sm:text-lg">
          {diagnosis.headline}
        </h2>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {diagnosis.metrics.map((metric) => (
          <MetricCard
            key={metric.label}
            label={metric.label}
            value={metric.value}
            hint={metric.hint}
            tone={metric.tone}
          />
        ))}
      </div>

      {budgetUnset ? (
        <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          <span className="font-medium">月预算未填写</span>
          ：「目标可行性」这一格是按 0 预算推算的，所以区间会退化成 +0% ~ +0%、结论偏向「偏高」。
          在左侧填上月预算后，这一格会跟着变。
        </p>
      ) : null}

      {confidence ? (
        <div className={cn("mt-3 rounded-md px-3 py-2 text-xs", confidenceClass)}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">诊断可信度 {confidence.label}</span>
            <span className="tabular-nums">{confidence.percent}%</span>
            <span className="text-muted-foreground">（分项评分与扣分原因在「更多」里）</span>
          </div>
          <p className="mt-0.5 leading-relaxed">{confidence.reason}</p>
        </div>
      ) : null}
    </section>
  );
}
