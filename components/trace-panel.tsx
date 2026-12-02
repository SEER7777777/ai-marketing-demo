"use client";

/**
 * Agent 运行报告
 *
 * 设计目标：让外行也能一眼看懂「它做了什么」。
 * 三条规则：
 *   1) 把 tool_call 和 tool_result 合成一行 —— 分两行看只是在展示协议，不是在讲过程；
 *   2) 提问这类关键节点单独着色，它是过程里唯一「人机交互」的时刻；
 *   3) 细节（入参出参）折起来，默认只给结论。
 */

import { Disclosure } from "@/components/disclosure";
import { cn } from "@/lib/utils";
import type { AgentRun, TraceStep } from "@/lib/agent/types";

/** 提问工具的固定名字（避免从服务端模块 import 进客户端） */
const ASK_TOOL = "ask_merchant";

type RowKind = "tool" | "ask" | "note" | "draft" | "finish" | "degrade" | "error" | "critique" | "revise";

interface Row {
  kind: RowKind;
  name: string;
  label: string;
  input?: unknown;
  output?: unknown;
  error?: string;
  latencyMs: number;
}

const KIND_META: Record<RowKind, { text: string; dot: string }> = {
  tool: { text: "调用工具", dot: "bg-slate-400" },
  ask: { text: "向商家提问", dot: "bg-brand" },
  note: { text: "过程说明", dot: "bg-amber-500" },
  draft: { text: "起草", dot: "bg-slate-600" },
  finish: { text: "交卷", dot: "bg-emerald-500" },
  degrade: { text: "降级", dot: "bg-rose-500" },
  error: { text: "出错", dot: "bg-rose-500" },
  critique: { text: "审校", dot: "bg-amber-700" },
  revise: { text: "按意见修改", dot: "bg-emerald-700" },
};

/** 把原始 trace 压成「人能读的行」 */
function toRows(trace: TraceStep[]): Row[] {
  const rows: Row[] = [];

  for (const step of trace) {
    const base = {
      name: step.name,
      label: step.label,
      input: step.input,
      output: step.output,
      error: step.error,
      latencyMs: step.latencyMs,
    };

    /* 工具调用：先占一行，等结果回来再合并进去 */
    if (step.type === "tool_call") {
      rows.push({ kind: "tool", ...base });
      continue;
    }

    /* 工具结果：合并到上一条同名工具行 */
    if (step.type === "tool_result" || step.type === "tool_error") {
      const last = rows[rows.length - 1];
      if (last && last.kind === "tool" && last.name === step.name) {
        last.output = step.output ?? last.output;
        last.error = step.error;
        last.latencyMs += step.latencyMs;
      } else {
        rows.push({
          kind: step.type === "tool_error" ? "error" : "tool",
          ...base,
        });
      }
      continue;
    }

    /* 提问：会连着出现两条（请求提问 + 完整问题），只保留信息更全的后一条 */
    if (step.name === ASK_TOOL) {
      const row: Row = { kind: "ask", ...base };
      const last = rows[rows.length - 1];
      if (last && last.kind === "ask") {
        rows[rows.length - 1] = row;
      } else {
        rows.push(row);
      }
      continue;
    }

    if (step.type === "finish") {
      rows.push({ kind: "finish", ...base });
      continue;
    }
    if (step.type === "degrade") {
      rows.push({ kind: "degrade", ...base });
      continue;
    }
    if (step.type === "draft") {
      rows.push({ kind: "draft", ...base });
      continue;
    }
    if (step.type === "critique") {
      rows.push({ kind: "critique", ...base });
      continue;
    }
    if (step.type === "revise") {
      rows.push({ kind: "revise", ...base });
      continue;
    }

    rows.push({ kind: "note", ...base });
  }

  return rows;
}

function formatLatency(ms: number) {
  if (ms <= 0) return "";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function preview(value: unknown, max = 400) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function TracePanel({ run }: { run: AgentRun | null }) {
  if (!run) {
    return (
      <div className="rounded-md border border-border bg-card p-3 text-xs leading-relaxed text-muted-foreground">
        还没有跑过 Agent。
        <br />
        点「用 Agent 重新诊断」之后，这里会显示它每一步做了什么 ——
        查了哪些数据、算了什么、在哪一步停下来问你、最后怎么交卷。
      </div>
    );
  }

  const rows = toRows(run.trace);

  const statusText =
    run.status === "done" ? "已完成" : run.status === "need_input" ? "等你回答" : "已降级";
  const statusClass =
    run.status === "done"
      ? "bg-emerald-100 text-emerald-800"
      : run.status === "need_input"
        ? "bg-brand-soft text-brand-ink"
        : "bg-rose-100 text-rose-800";

  return (
    <div className="space-y-3 text-xs">
      {/* 汇总 */}
      <div className="rounded-md border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-md px-2 py-0.5 font-medium", statusClass)}>
            {statusText}
          </span>
          <span className="text-slate-500">共 {rows.length} 个步骤</span>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-slate-600">
          <span>
            模型往返 <b className="text-slate-900">{run.usage.rounds}</b> 轮
          </span>
          <span>
            工具调用 <b className="text-slate-900">{run.usage.toolCalls}</b> 次
          </span>
          <span>
            总耗时 <b className="text-slate-900">{Math.round(run.usage.latencyMs / 1000)}s</b>
          </span>
          <span>
            消耗 <b className="text-slate-900">{run.usage.totalTokens}</b> tokens
          </span>
          {run.usage.cacheHitTokens > 0 ? (
            <span className="text-emerald-700">
              其中 <b>{run.usage.cacheHitTokens}</b> 命中缓存
            </span>
          ) : null}
        </div>

        {run.status === "degraded" ? (
          <p className="mt-2 rounded-md bg-rose-50 p-2 text-rose-800">
            降级原因：{run.degradedReason}
          </p>
        ) : null}
        
        {run.critique ? (
          <div
            className={cn(
              "mt-2 rounded-md p-2",
              run.critique.pass ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900",
            )}
          >
            <div className="font-medium">
              审校：{run.critique.pass ? "通过" : `${run.critique.issues.length} 处问题未修完`}
            </div>
            {run.critique.summary ? <p className="mt-0.5">{run.critique.summary}</p> : null}
            {run.critique.issues.length > 0 ? (
              <ul className="mt-1 space-y-0.5">
                {run.critique.issues.map((issue) => (
                  <li key={issue.id}>
                    · [{issue.severity}] {issue.where}：{issue.problem}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}


        {run.status === "need_input" ? (
          <p className="mt-2 rounded-md bg-brand-soft p-2 text-brand-ink">
            它停下来了，正在等商家回答上面那个问题。
          </p>
        ) : null}
      </div>

      {/* 时间线 */}
      <ol className="space-y-2">
        {rows.map((row, index) => {
          const meta = KIND_META[row.kind];
          const hasDetail = row.input !== undefined || row.output !== undefined || row.error;

          return (
            <li key={`${row.name}-${index}`} className="relative pl-5">
              <span
                className={cn("absolute top-1.5 left-0 size-2 rounded-full", meta.dot)}
                aria-hidden
              />
              <div className="rounded-md border border-border bg-card p-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-slate-800">
                    {index + 1}. {row.label}
                  </span>
                  <span className="shrink-0 text-slate-500">{formatLatency(row.latencyMs)}</span>
                </div>

                <div className="mt-0.5 text-slate-500">
                  {meta.text} · {row.name}
                </div>

                {row.error ? <div className="mt-1 text-rose-700">{row.error}</div> : null}

                {hasDetail ? (
                  <Disclosure summary="看细节">
                    {row.input !== undefined ? (
                      <div className="space-y-1">
                        <div className="font-medium text-slate-700">入参</div>
                        <pre className="overflow-x-auto rounded bg-card p-1.5 text-[11px] leading-relaxed text-slate-600">
                          {preview(row.input)}
                        </pre>
                      </div>
                    ) : null}
                    {row.output !== undefined ? (
                      <div className="mt-1.5 space-y-1">
                        <div className="font-medium text-slate-700">返回</div>
                        <pre className="overflow-x-auto rounded bg-card p-1.5 text-[11px] leading-relaxed text-slate-600">
                          {preview(row.output)}
                        </pre>
                      </div>
                    ) : null}
                  </Disclosure>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <p className="text-slate-500">
        说明：这里只展示过程，不含任何商家隐私；模型名与 prompt 版本在提示条上。
      </p>
    </div>
  );
}