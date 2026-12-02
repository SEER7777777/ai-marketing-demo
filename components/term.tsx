"use client";

import { useEffect, useRef, useState } from "react";

import { lookupGlossary } from "@/lib/glossary";
import { cn } from "@/lib/utils";

/**
 * 术语：点一下弹出人话解释。
 * 刻意用「点击」而不是「鼠标悬停」——手机上没法悬停，点击在电脑和手机上都好用。
 */
export function Term({ k, className }: { k: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const entry = lookupGlossary(k);

  // 点页面其他地方就收起
  useEffect(() => {
    if (!open) return;
    const handleClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, [open]);

  // 术语库里没有这个词就原样显示，不报错
  if (!entry) return <span className={className}>{k}</span>;

  return (
    <span ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="true"
        aria-expanded={open}
        className={cn(
          /* 视觉尺寸保持内联不动，用负 margin + padding 把命中区撑到 44px 高 */
          "-my-3.5 cursor-help rounded px-0.5 py-3.5 underline decoration-dotted decoration-slate-400 underline-offset-2 transition-colors hover:bg-brand-soft hover:text-brand-ink",
          className,
        )}
      >
        {entry.key}
      </button>
      {open ? (
        <span className="absolute bottom-full left-0 z-30 mb-1 block w-64 max-w-[80vw] rounded-lg border border-border bg-popover p-3 text-left text-xs leading-relaxed font-normal text-muted-foreground shadow-lg">
          <span className="block font-medium text-slate-900">
            {entry.key}
            <span className="ml-1 font-normal text-slate-500">{entry.fullName}</span>
          </span>
          <span className="mt-1 block">{entry.plain}</span>
          <span className="mt-1 block text-slate-500">例如：{entry.example}</span>
        </span>
      ) : null}
    </span>
  );
}
