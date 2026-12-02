"use client";

import { useEffect, useRef } from "react";

import { Badge } from "@/components/ui/badge";
import { SectionCard } from "@/components/section-card";
import { sources } from "@/lib/mock";
import { cn } from "@/lib/utils";
import type { Credibility } from "@/lib/types";

const credibilityLabel: Record<Credibility, string> = {
  high: "高可信",
  medium: "中可信",
  low: "低可信",
};

const credibilityClass: Record<Credibility, string> = {
  high: "bg-emerald-100 text-emerald-800",
  medium: "bg-amber-100 text-amber-800",
  low: "bg-slate-200 text-slate-700",
};

export function SourcePanel({
  activeId,
  citationCounts = {},
}: {
  activeId?: string | null;
  citationCounts?: Record<string, number>;
}) {
  const containerRef = useRef<HTMLUListElement>(null);

  // 被点中的来源高亮 + 滚动到可见区域（手机上右栏在下面，需要滚过去）
  useEffect(() => {
    if (!activeId || !containerRef.current) return;
    const target = containerRef.current.querySelector(`[data-source-id="${activeId}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeId]);

  return (
    <SectionCard title="引用来源" hint={`共 ${sources.length} 条 · 每条建议都可溯源`}>
      <ul ref={containerRef} className="space-y-3">
        {sources.map((source) => {
          const active = activeId === source.id;
          const cited = citationCounts[source.id] ?? 0;
          return (
            <li
              key={source.id}
              data-source-id={source.id}
              className={cn(
                "scroll-mt-24 rounded-md border p-2.5 text-xs transition-colors",
                active
                  ? "border-brand bg-brand-soft"
                  : "border-border",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-slate-900">{source.name}</span>
                <Badge className={credibilityClass[source.credibility]}>
                  {credibilityLabel[source.credibility]}
                </Badge>
              </div>
              <div className="mt-1 text-slate-500">
                {source.publisher} · {source.publishedAt}
              </div>
              <div className="mt-0.5 text-slate-500">
                版本 {source.version}
                {cited > 0 ? ` · 本次诊断被引用 ${cited} 次` : ""}
              </div>
              {source.note ? <div className="mt-1 text-slate-500">备注：{source.note}</div> : null}
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}