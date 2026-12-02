"use client";

/**
 * 右侧细节抽屉：只承载「依据」和「过程」
 *
 * 边界划在这：
 *   依据 —— 商户要看的（这条建议哪来的）
 *   过程 —— 面试官/开发要看的（Agent 怎么跑的）
 * 「问 AI」已经提升为中栏主 Tab，不再放这里。
 *
 * 无障碍（本轮补齐）：
 *   1) role="dialog" + aria-modal：读屏会把它当模态层，不再念背景内容；
 *   2) 打开时把焦点移进来、关闭时还给原来的元素 —— 否则键盘用户会被扔回页面顶部；
 *   3) Tab / Shift+Tab 圈在抽屉内，不会跑到被遮住的背景上；
 *   4) 锁背景滚动，避免手机上"透传滚动"。
 */

import { useEffect, useId, useRef } from "react";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type DrawerTab = "evidence" | "trace";

/** 抽屉内可获得焦点的元素 */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function DetailDrawer({
  open,
  tab,
  onTabChange,
  onClose,
  evidence,
  trace,
}: {
  open: boolean;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  evidence: React.ReactNode;
  trace: React.ReactNode;
}) {
  const panelRef = useRef<HTMLElement>(null);
  /** 打开前的焦点，关闭时还回去 */
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    restoreRef.current = document.activeElement as HTMLElement | null;

    const panel = panelRef.current;
    /* 焦点移进抽屉：优先落在关闭按钮上，读屏会先念标题 */
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel)?.focus();

    /* 锁背景滚动 */
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      /* 焦点陷阱：只在抽屉内的可聚焦元素之间循环 */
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
      /* 关闭后把焦点还给打开它的那个 chip */
      restoreRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="关闭细节面板"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40"
      />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-border bg-muted shadow-2xl outline-none"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border bg-card px-3 py-2">
          <span id={titleId} className="text-sm font-semibold text-slate-900">
            细节
          </span>
          <Button size="xs" variant="ghost" onClick={onClose} aria-label="关闭细节面板">
            <X className="size-4" aria-hidden />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <Tabs value={tab} onValueChange={(value) => onTabChange(value as DrawerTab)}>
            <TabsList className="w-full">
              <TabsTrigger value="evidence">依据</TabsTrigger>
              <TabsTrigger value="trace">过程</TabsTrigger>
            </TabsList>

            <TabsContent value="evidence" className="mt-3">
              {evidence}
            </TabsContent>
            <TabsContent value="trace" className="mt-3">
              {trace}
            </TabsContent>
          </Tabs>
        </div>
      </aside>
    </div>
  );
}