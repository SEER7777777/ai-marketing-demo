"use client";

import { SectionCard } from "@/components/section-card";
import { cn } from "@/lib/utils";
import type { ScoreCardResult } from "@/lib/types";
import { AutoTerm } from "@/components/auto-term";
import { Disclosure } from "@/components/disclosure";
import { MetricCard } from "@/components/metric-card";
import { toneBar, toneFromScore, type Tone } from "@/lib/tone";



export function ScoreCard({ result }: { result: ScoreCardResult }) {
  return (
    <SectionCard 
    id="scorecard" 
    title="7 维评分卡" 
    hint="在「预算」Tab 拖动滑块，这里会同步重算"
    >
      <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MetricCard
            label="加权总分"
            value={`${result.totalScore.toFixed(1)} / 5`}
            tone={toneFromScore(result.totalScore)}
          />
          <MetricCard label="换算成百分制" value={`${result.totalPercent} 分`} />
          <MetricCard label="整体评价" value={result.grade} />
          <MetricCard
            label="数据置信度"
            value={`${result.confidence.label} · ${result.confidence.percent}%`}
            tone={
              result.confidence.level === "high"
                ? "good"
                : result.confidence.level === "medium"
                  ? "warn"
                  : "bad"
            }
          />
        </div>
        <p className="text-xs text-slate-500">{result.confidence.reason}</p>

        <ul className="space-y-3">
          {result.items.map((item) => {
              const tone: Tone = toneFromScore(item.score);
              return (
                <li key={item.key} className="rounded-md border border-slate-200 p-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900">
                      {item.label}
                      <span className="ml-1 text-slate-500">权重 {Math.round(item.weight * 100)}%</span>
                    </span>
                    <span className="text-base font-semibold text-slate-900">
                    {item.score.toFixed(1)} / 5
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cn("h-full rounded-full", toneBar[tone])}
                      style={{ width: `${(item.score / 5) * 100}%` }}
                    />
                  </div>
                  <Disclosure summary="为什么是这个分">
                    <AutoTerm text={item.reason} />
                    {item.deductions.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-rose-700">
                        {item.deductions.map((line) => (
                          <li key={line}>
                            · 为什么扣分：<AutoTerm text={line} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {item.missingData.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-amber-700">
                        {item.missingData.map((line) => (
                          <li key={line}>
                            · 缺的数据：<AutoTerm text={line} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </Disclosure>
                </li>
              );
            })}
        </ul>

        <p className="text-xs text-slate-500">
          评分由本地规则计算（非真实模型输出），预算变动会实时重算；分数不代表收益预测。
        </p>
      </div>
    </SectionCard>
  );
}
