"use client";

/**
 * Agent 的提问弹层
 *
 * 为什么用居中弹层而不是抽屉/内联卡片：
 * 「被叫住」就应该打断你。抽屉可以忽略，卡片可能根本没人看，
 * 而这个问题的答案是 Agent 继续跑下去的必要条件。
 *
 * 刻意不支持 Esc 关闭：关掉会让会话悬在半空，用户还得回来处理。
 * 要么选一个，要么明确点「跳过」。
 *
 * 无障碍（本轮补齐）：
 *   1) role="alertdialog" + aria-modal + aria-labelledby/describedby；
 *   2) 打开时焦点落在第一个选项上，键盘用户能直接回车；
 *   3) Tab 圈在弹层内（不支持 Esc 关闭，更需要焦点陷阱）；
 *   4) 锁背景滚动。
 * 注意：因为刻意不支持 Esc，所以焦点陷阱不是可选项 —— 否则键盘用户会被困在背景里。
 */

import { useEffect, useId, useRef } from "react";

import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PendingQuestion } from "@/lib/agent/types";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AskDialog({
  pending,
  busy,
  onAnswer,
  onSkip,
}: {
  pending: PendingQuestion;
  busy: boolean;
  onAnswer: (value: string) => void;
  onSkip: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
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
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/40" />

      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Sparkles className="size-4 text-brand" aria-hidden />
          <span id={titleId} className="text-sm font-semibold text-slate-900">
            想跟你确认一件事
          </span>
        </div>

        <div className="space-y-3 p-4">
          <p id={descId} className="text-sm leading-relaxed text-slate-900">
            {pending.question}
          </p>

          <p className="rounded-md bg-muted p-2.5 text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-slate-700">为什么问：</span>
            {pending.why}
          </p>

          <div className="flex flex-col gap-2 pt-1">
            {pending.options.map((option) => (
              <Button
                key={option.value}
                variant="outline"
                size="sm"
                className="justify-start"
                disabled={busy}
                onClick={() => onAnswer(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
          <span className="text-xs text-slate-500">跳过后，这条结论会标成「数据不足」</span>
          <Button variant="ghost" size="xs" disabled={busy} onClick={onSkip}>
            跳过这题
          </Button>
        </div>
      </div>
    </div>
  );
}