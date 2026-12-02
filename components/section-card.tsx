import type { ReactNode } from "react";

import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 分区卡片：白底 + 顶部一条分隔线，分区靠留白和标题字号，
 * 不靠彩色侧条和多层描边（这是「AI 面板感」的主要来源之一）。
 *
 * collapsible = true 时，标题条变成可点击的折叠开关。
 * 场景：经营画像表单很高，商户填完要能收起来专心看结论。
 *
 * 注意 overflow-visible：术语气泡要从卡片里往上弹出，不能被裁掉。
 */
export function SectionCard({
  id,
  title,
  hint,
  className,
  children,
  collapsible = false,
  defaultOpen = true,
}: {
  id?: string;
  title: string;
  hint?: string;
  className?: string;
  children: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
}) {
  const headerInner = (
    <>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        {title}
        {collapsible ? (
          <span className="ml-auto text-slate-400">
            <ChevronDown className="size-4 group-open:hidden" aria-hidden />
            <ChevronUp className="hidden size-4 group-open:inline" aria-hidden />
          </span>
        ) : null}
      </h2>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </>
  );

  /* 可折叠版：用原生 <details>，手机上点得开，也不需要托管状态 */
  if (collapsible) {
    return (
      <details
        id={id}
        open={defaultOpen}
        className={cn(
          "group scroll-mt-24 overflow-visible rounded-lg border border-border bg-card text-card-foreground",
          className,
        )}
      >
        <summary
          className={cn(
            "cursor-pointer list-none rounded-t-lg border-b border-border px-4 py-3 [&::-webkit-details-marker]:hidden",
          )}
        >
          {headerInner}
        </summary>
        <div className="px-4 py-4">{children}</div>
      </details>
    );
  }

  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-24 overflow-visible rounded-lg border border-border bg-card text-card-foreground",
        className,
      )}
    >
      <header className="rounded-t-lg border-b border-border px-4 py-3">
        {headerInner}
      </header>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}
