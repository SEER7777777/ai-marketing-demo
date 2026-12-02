"use client";

import { AutoTerm } from "@/components/auto-term";
import { Disclosure } from "@/components/disclosure";
import { MetricCard } from "@/components/metric-card";
import { SectionCard } from "@/components/section-card";
import { SourceChips } from "@/components/source-chips";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import type { BudgetPlan, SimulationMetric, SimulationResult } from "@/lib/types";

const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;
const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;

function formatRange(metric: SimulationMetric) {
  if (metric.unit === "元") return `${money(metric.low)} ~ ${money(metric.high)}`;
  if (metric.unit === "%") return `${pct(metric.low)} ~ ${pct(metric.high)}`;
  return `${metric.low} ~ ${metric.high} ${metric.unit}`;
}

/**
 * 预算 Tab：把钱怎么分（可拖动）和分了会怎样（模拟区间）合成一张卡。
 * 原来这是两张平级的卡，商户看完分配还得往下翻才知道产出 —— 中间断了一次注意力。
 *
 * 空状态（本轮补）：
 *   月预算没填时，引擎会把预算当 0，于是分配额全是 ¥0、金额区间退化成「¥0 ~ ¥0」，
 *   但核销率/获客成本/曝光次数这些与预算无关的指标照常输出 ——
 *   合在一起看像「不花钱也能有几百次曝光」。
 *   引擎算法不动，这里只决定「预算为空时先不渲染这两块」，并说清为什么。
 */
export function BudgetPanel({
  plan,
  simulation,
  activeSourceId,
  onSelectSource,
  onBudgetChange,
}: {
  plan: BudgetPlan;
  simulation: SimulationResult;
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
  onBudgetChange: (value: number) => void;
}) {
  const budget = plan.monthlyBudget;
  const budgetUnset = budget === 0;
  const total = plan.allocations.reduce((sum, item) => sum + item.amount, 0);
  const maxRatio = Math.max(...plan.allocations.map((item) => item.ratio));

  return (
    <SectionCard id="budget" title="预算与预期产出" hint="拖动滑块只改试算值，不改你填的预算">
      <div className="space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <MetricCard
            label="月抖音预算"
            value={budgetUnset ? "未填写" : money(budget)}
            hint={budgetUnset ? "拖下面的滑块即可设定" : "拖动下面的滑块即可调整"}
          />
          <MetricCard
            label="建议合计"
            value={budgetUnset ? "待定" : money(total)}
            hint={
              budgetUnset
                ? "先有月预算才能算分配"
                : total === budget
                  ? "与月预算刚好对齐"
                  : `与月预算差 ${money(total - budget)}`
            }
            tone={budgetUnset ? "neutral" : total === budget ? "good" : "warn"}
          />
        </div>

        <Slider
          aria-label="月抖音预算（试算）"
          /**
           * 滑块位置必须反映「当前正在试算的那个值」，而不是「商家填的值」。
           * 预算填 3000 或 80000 时，thumb 会停在两端，滑块量程本身仍固定 5千-6万，
           * 但拖出来的值会写进试算状态，不会再回头改商家填的那一格。
           */
          value={[Math.min(Math.max(budget, 5000), 60000)]}
          min={5000}
          max={60000}
          step={1000}
          onValueChange={(value) =>
            onBudgetChange(Number(Array.isArray(value) ? value[0] : value))
          }
        />
        <div className="flex justify-between text-xs text-slate-500">
          <span>¥5,000</span>
          <span>¥60,000</span>
        </div>

        {budgetUnset ? (
          <div className="space-y-2 rounded-lg border border-dashed border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
            <p className="font-medium text-slate-900">月预算还没填，下面两块先不显示</p>
            <p>
              这两块都是从月预算推出来的：预算决定「五个渠道各分多少钱」，也决定「预期核销成交额落在什么区间」。
              预算为空时它们会退化成一串 ¥0，看上去像「不花钱也能有产出」，容易误读，所以这里先留空。
            </p>
            <p>
              在左侧「经营画像 → ④ 预算与目标」填一个月预算；或者直接拖上面的滑块，
              按某个金额先试算一遍 —— 拖动只改试算值，不会改写你在左侧填的预算。
              最小值 ¥5,000。
            </p>
          </div>
        ) : (
          <>
            <ul className="space-y-2.5">
              {plan.allocations.map((item) => (
                <li key={item.channelId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800">{item.label}</span>
                    <span className="text-slate-600">
                      {money(item.amount)} · {pct(item.ratio)}
                      <span
                        className={cn(
                          "ml-2",
                          item.delta > 0
                            ? "text-emerald-700"
                            : item.delta < 0
                              ? "text-rose-700"
                              : "text-slate-500",
                        )}
                      >
                        {item.delta > 0
                          ? `比现状 +${money(item.delta)}`
                          : item.delta < 0
                            ? `比现状 -${money(Math.abs(item.delta))}`
                            : "与现状持平"}
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-slate-800"
                      style={{ width: `${Math.round((item.ratio / maxRatio) * 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500">
                    <AutoTerm text={item.reason} />
                  </p>
                </li>
              ))}
            </ul>

            <Disclosure summary="这 5 笔钱为什么这么分">
              <ul className="space-y-1">
                {plan.allocations.map((item) => (
                  <li key={item.channelId}>
                    · <span className="font-medium text-slate-700">{item.label}：</span>
                    <AutoTerm text={item.reason} />
                  </li>
                ))}
              </ul>
            </Disclosure>

            <Disclosure summary={`分配说明与提醒（${plan.notes.length} 条）`}>
              <ul className="space-y-1">
                {plan.notes.map((note) => (
                  <li key={note}>
                    · <AutoTerm text={note} />
                  </li>
                ))}
              </ul>
            </Disclosure>

            {/* ───────── 以下原属「模拟可行性」卡，合并进预算卡 ───────── */}
            <div className="border-t border-slate-200 pt-3">
              <div className="mb-2 text-xs font-medium text-slate-500">按这个分法，预期产出</div>

              <div className="flex items-start gap-2 rounded-md bg-amber-50 p-2.5 text-xs text-amber-900">
                <Badge className="bg-amber-200 text-amber-900">模拟</Badge>
                <p>{simulation.disclaimer}</p>
              </div>

              <ul className="mt-3 space-y-3">
                {simulation.metrics.map((metric) => (
                  <li key={metric.key} className="space-y-1">
                    <MetricCard label={metric.label} value={formatRange(metric)} />
                    <Disclosure summary="这个区间怎么算出来的">
                      <span className="font-medium text-slate-700">推算依据：</span>
                      <AutoTerm text={metric.basis} />
                      <SourceChips
                        ids={metric.sourceIds}
                        activeSourceId={activeSourceId}
                        onSelectSource={onSelectSource}
                      />
                    </Disclosure>
                  </li>
                ))}
              </ul>

              <div
                className={cn(
                  "mt-3 rounded-md p-2.5 text-xs",
                  simulation.goalAssessment.achievable
                    ? "bg-emerald-50 text-emerald-900"
                    : "bg-rose-50 text-rose-900",
                )}
              >
                <span className="font-medium">与目标的对照：</span>
                {simulation.goalAssessment.text}
              </div>

              <Disclosure summary={`推算前提（${simulation.assumptions.length} 条）`}>
                <ul className="space-y-0.5">
                  {simulation.assumptions.map((line) => (
                    <li key={line}>
                      · <AutoTerm text={line} />
                    </li>
                  ))}
                </ul>
              </Disclosure>
            </div>
          </>
        )}
      </div>
    </SectionCard>
  );
}