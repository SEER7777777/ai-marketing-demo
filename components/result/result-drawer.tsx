"use client";

/**
 * 详情抽屉（点开任一摘要框后滑出）
 *
 * 和旧 DetailDrawer 的关系：
 *   旧的那个只装「依据」和「过程」两个 Tab，是新东西的**真子集**。
 *   这里把原 Tabs 里四个面板（行动 / 预算 / 问 AI / 评分卡）也收进来，
 *   因为顶部导航没了，这些内容必须还有地方去。
 *
 * 无障碍：沿用旧实现的四条（role=dialog、焦点移入/归还、Tab 焦点陷阱、锁背景滚动），
 *        一条都没有削弱。
 *
 * 承载的抽屉类型由父组件决定，这里只管「怎么展示一个抽屉」。
 */

import { useEffect, useId, useRef } from "react";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type DrawerKind =
  | { type: "finding"; tileKey: string }
  | { type: "actions" }
  | { type: "budget" }
  | { type: "guardrail" }
  | { type: "score" }
  | { type: "evidence" }
  | { type: "trace" };

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function ResultDrawer({
  open,
  title,
  eyebrow,
  children,
  footer,
  onClose,
}: {
  open: boolean;
  title: string;
  /** 标题上方的小标签，如「P0 到店转化」 */
  eyebrow?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    restoreRef.current = document.activeElement as HTMLElement | null;

    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel)?.focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (items.length === 0) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!event.shiftKey && active === lastEl) {
        event.preventDefault();
        firstEl.focus();
      } else if (event.shiftKey && active === firstEl) {
        event.preventDefault();
        lastEl.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      restoreRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="关闭详情面板"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]"
      />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "absolute inset-y-0 right-0 flex w-full max-w-[560px] flex-col bg-card outline-none",
          "shadow-[-18px_0_50px_-20px_rgb(0_0_0_/_0.35)]",
        )}
      >
        <div className="relative shrink-0 border-b border-black/5 px-5 pb-3.5 pt-4">
          {eyebrow ? <div className="mb-1.5 flex items-center gap-2">{eyebrow}</div> : null}
          <h2
            id={titleId}
            className="pr-10 text-base font-semibold leading-snug tracking-tight text-slate-900"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭详情面板"
            className="absolute right-3 top-3 grid size-8.5 place-items-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <div className="shrink-0 border-t border-black/5 bg-slate-50/80 px-5 py-3">{footer}</div>
        ) : null}
      </aside>
    </div>
  );
}

/** 抽屉内的小节标题：等宽小字 + 大写间距，和原型一致 */
export function DrawerSection({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("mb-5 last:mb-0", className)}>
      <h3 className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-slate-500">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** 三格关键数字：数字 + 它是什么 + 怎么算的 */
export function NumberRow({
  items,
}: {
  items: { value: string; label: string; hint?: string }[];
}) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-black/5 bg-slate-50/80 px-3 py-2.5">
          <div className="text-lg font-semibold leading-tight tracking-tight text-slate-900 tnum">
            {item.value}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">{item.label}</div>
          {item.hint ? (
            <div className="mt-1 text-[11px] leading-snug text-slate-600">{item.hint}</div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
