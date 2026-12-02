"use client";

/**
 * 诊断中：逐步骤进度屏
 *
 * 四个步骤不是装饰，它们对应引擎里真实存在的四段计算：
 *   1) withDerivedRates  —— 把「数量」换算成核销率/复购率/毛利率
 *   2) diagnose          —— 对照行业基准，生成候选问题
 *   3) buildStrategies / buildActions —— 每个渠道配一条动作
 *   4) buildScoreCard / buildBudgetPlan —— 排优先级、算预算
 *
 * ⚠ 这里**不接管任何真实进度**。引擎是同步纯函数，跑完就是 0.1 秒，
 *   没有可上报的进度事件。所以这是一个「对话式的最小展示时长」：
 *   动画跑完才揭晓结果，避免 0.1 秒闪一下什么都看不清。
 *   如果将来换成长耗时接口，只要把 steps 的状态改成受控即可，UI 不用重写。
 *
 * 尊重 prefers-reduced-motion：动效关掉后，直接显示全部完成（CSS 层负责）。
 */

import { useEffect, useState } from "react";

import { Check, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/** 每一步的文案：写的都是系统真正在做的事 */
const STEPS = [
  { label: "核对你填的数据有没有对不上", ms: 380 },
  { label: "对照同城同品类行业基准", ms: 520 },
  { label: "算每个渠道该做什么动作", ms: 460 },
  { label: "按严重程度排优先级", ms: 380 },
];

const TOTAL_MS = STEPS.reduce((sum, step) => sum + step.ms, 0);

export function DiagnosisRunning({
  hint,
  waitedSeconds,
}: {
  /** 父组件给的补充说明（单次模型 / Agent 的等待文案） */
  hint?: string;
  waitedSeconds?: number;
}) {
  const [doneCount, setDoneCount] = useState(0);

  useEffect(() => {
    const timers: number[] = [];
    let elapsed = 0;
    STEPS.forEach((step, index) => {
      elapsed += step.ms;
      timers.push(window.setTimeout(() => setDoneCount(index + 1), elapsed));
    });
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  const activeIndex = Math.min(doneCount, STEPS.length - 1);

  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center sm:py-24">
      <LoaderCircle className="mx-auto mb-5 size-9 animate-spin text-brand" aria-hidden />
      <h2 className="text-lg font-semibold tracking-tight text-slate-900">正在读你的经营画像</h2>
      <p className="mt-1.5 text-[13px] text-slate-500">
        {hint ?? "大约 10 秒，别关页面"}
      </p>

      <div
        className="mx-auto mt-7 max-w-sm text-left"
        role="status"
        aria-live="polite"
        aria-label="诊断进度"
      >
        {STEPS.map((step, index) => {
          const done = index < doneCount;
          const active = index === activeIndex && doneCount < STEPS.length;
          return (
            <div
              key={step.label}
              className={cn(
                "flex items-center gap-3 border-b border-black/5 py-2.5 text-[13px] last:border-b-0",
                done ? "text-slate-600" : active ? "font-medium text-slate-900" : "text-slate-400",
              )}
            >
              <span
                className={cn(
                  "grid size-4.5 shrink-0 place-items-center rounded-full border",
                  done
                    ? "border-emerald-600 bg-emerald-600"
                    : active
                      ? "animate-spin border-brand border-t-transparent"
                      : "border-slate-300",
                )}
                aria-hidden
              >
                {done ? <Check className="size-2.5 text-white" strokeWidth={3} /> : null}
              </span>
              {step.label}
              <span className="ml-auto font-mono text-[11px] tabular-nums text-slate-400">
                {done ? `${(step.ms / 1000).toFixed(1)}s` : ""}
              </span>
            </div>
          );
        })}
      </div>

      {waitedSeconds !== undefined && waitedSeconds >= 3 ? (
        <p className="mt-4 font-mono text-[11px] tabular-nums text-slate-500">
          已等待 {waitedSeconds} 秒
        </p>
      ) : null}
    </div>
  );
}

/** 让父组件知道「这段时间过去后可以揭晓了」 */
export const DIAGNOSIS_ANIMATION_MS = TOTAL_MS;
