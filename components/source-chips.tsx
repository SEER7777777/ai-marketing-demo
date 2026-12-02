"use client";

import { getSource } from "@/lib/mock";
import { cn } from "@/lib/utils";

/** 来源小标签：点一下，右栏对应来源高亮。诊断报告和策略建议共用。 */
export function SourceChips({
  ids,
  activeSourceId,
  onSelectSource,
}: {
  ids: string[];
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {ids.map((id) => {
        const source = getSource(id);
        if (!source) return null;
        const active = activeSourceId === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectSource(id)}
            className={cn(
              "inline-flex h-11 items-center rounded-full border px-4 text-xs transition-colors",
              active
                ? "border-brand bg-brand-soft text-brand-ink"
                : "border-border text-slate-600 hover:border-brand hover:bg-brand-soft hover:text-brand-ink",
            )}
          >
            来源：{source.name}
          </button>
        );
      })}
    </div>
  );
}
