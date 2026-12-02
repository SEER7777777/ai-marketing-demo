"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import type { ReactNode } from "react";

/**
 * 「查看依据」折叠区：默认收起，点开才显示细节。
 * 用原生 <details> 实现，不依赖组件库，手机上点得开。
 */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
}: {
  summary: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="group mt-2">
      {/* py-3.5 + -my-3.5：视觉位置不变，命中区撑到 44px（原来只有 18px 高，手机上很难点） */}
      <summary className="-my-3.5 flex cursor-pointer list-none items-center py-3.5 text-xs font-medium text-slate-500 hover:text-brand-ink">
        {summary}
        <ChevronDown className="ml-1 inline size-3.5 text-slate-400 group-open:hidden" aria-hidden />
        <ChevronUp className="ml-1 hidden size-3.5 text-slate-400 group-open:inline" aria-hidden />
      </summary>
      <div className="mt-1.5 rounded-md bg-muted p-2 text-xs leading-relaxed text-muted-foreground">
        {children}
      </div>
    </details>
  );
}
