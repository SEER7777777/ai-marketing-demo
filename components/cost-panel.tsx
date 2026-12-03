"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/section-card";
import {
  addToSummary,
  EMPTY_SUMMARY,
  estimateCost,
  formatCny,
  normalizeUsage,
  PRICE_SOURCE_URL,
  PRICE_TABLE_DATE,
  type CostSummary,
} from "@/lib/ai/cost";

const STORAGE_KEY = "ai-marketing-copilot:cost:v1";

/** 父组件每跑完一次诊断就换一个 id，面板靠 id 去重，避免重复渲染时加两遍 */
export interface CostRunInput {
  id: string;
  model: string | null;
  usage: unknown;
}

export function CostPanel({ run }: { run: CostRunInput | null }) {
  const [summary, setSummary] = useState<CostSummary>(EMPTY_SUMMARY);
  const [lastLabel, setLastLabel] = useState<string | null>(null);

  const hydratedRef = useRef(false);
  const seenIdRef = useRef<string | null>(null);

  /* 挂载时读回累计值。
     ⚠ 必须只执行一次：开发模式下 React 会把 effect 跑两遍（StrictMode），
     第二次读回的仍是旧的 localStorage 值，会把刚累加进去的金额覆盖回 0
     —— 表现为「最近一次有金额，但累计调用 0 次、累计花费 ¥0」。 */
  useEffect(() => {
    if (hydratedRef.current) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setSummary({ ...EMPTY_SUMMARY, ...(JSON.parse(raw) as Partial<CostSummary>) });
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    hydratedRef.current = true;
  }, []);

  /* 累计值变了就存回去（放在这里，不放进 setState 的回调里） */
  useEffect(() => {
    if (!hydratedRef.current) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(summary));
  }, [summary]);

  /* 新的一次运行：算钱、累加。seenIdRef 保证同一 run 只记一次 */
  useEffect(() => {
    if (!run || seenIdRef.current === run.id) return;
    seenIdRef.current = run.id;

    const usage = normalizeUsage(run.usage);
    if (!usage) return;

    const estimate = run.model ? estimateCost(run.model, usage) : null;
    setLastLabel(estimate ? formatCny(estimate.costCny) : "未配置价格");
    setSummary((prev) => addToSummary(prev, usage, estimate));
  }, [run]);

  const clear = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    setSummary(EMPTY_SUMMARY);
    setLastLabel(null);
  };

  const hitRate =
    summary.promptTokens > 0
      ? Math.round((summary.cacheHitTokens / summary.promptTokens) * 100)
      : 0;

  return (
    <SectionCard title="模型成本" hint="只统计本浏览器调用 · 按高峰价估算">
      <dl className="space-y-1 text-xs text-muted-foreground">
        <div className="flex justify-between gap-2">
          <dt>累计调用</dt>
          <dd className="font-medium tabular-nums text-slate-800">
            {summary.calls} 次{lastLabel ? `（最近一次 ${lastLabel}）` : ""}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>输入 / 输出 token</dt>
          <dd className="font-mono tabular-nums text-slate-800">
            {summary.promptTokens.toLocaleString()} / {summary.completionTokens.toLocaleString()}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>缓存命中率</dt>
          <dd className="tabular-nums text-slate-800">{hitRate}%</dd>
        </div>
        <div className="flex justify-between gap-2 border-t border-border pt-1">
          <dt>累计花费</dt>
          <dd className="font-semibold tabular-nums text-slate-900">{formatCny(summary.costCny)}</dd>
        </div>
        {summary.unpricedCalls > 0 && (
          <p className="text-[11px] text-amber-700">
            其中 {summary.unpricedCalls} 次调用没算进金额（模型未配价格）
          </p>
        )}
      </dl>

      <div className="mt-2 flex items-center justify-between gap-2">
        <a
          href={PRICE_SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-11 items-center text-xs text-slate-500 underline-offset-2 hover:underline"
          title="单价按这个页面抄的，价格变了要改 lib/ai/cost.ts"
        >
          单价日期 {PRICE_TABLE_DATE}
        </a>
        <Button variant="ghost" size="xs" onClick={clear}>
          清空
        </Button>
      </div>
    </SectionCard>
  );
}
