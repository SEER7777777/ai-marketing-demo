/**
 * Agent 主循环
 *
 * 三态出口：
 *   done       —— finish 通过校验，交卷
 *   need_input —— 模型调用 ask_merchant，暂停等商家回答（会话存进 session.ts）
 *   degraded   —— 任何护栏触发或异常，退回规则版
 *
 * 四道护栏：轮次 / 工具次数 / token 预算 / 总超时。
 */

import {
  ASK_TOOL_NAME,
  ASK_TOOL_SPEC,
  buildPending,
  isValidAnswer,
  missingSlotFields,
  optionLabel,
  parseAskRequest,
  slotLabel,
} from "@/lib/agent/ask";
import { AGENT_LIMITS } from "@/lib/agent/config";
import { runCritic } from "@/lib/agent/critic";
import { prepareDraft } from "@/lib/agent/draft";
import { FINISH_TOOL_NAME, FINISH_TOOL_SPEC } from "@/lib/agent/finish";
import { buildAgentSystemPrompt, buildAgentUserPrompt } from "@/lib/agent/prompt";
import { dropSession, loadSession, saveSession } from "@/lib/agent/session";
import { runTool, toChatToolSpecs } from "@/lib/agent/tools";
import { EMPTY_USAGE } from "@/lib/agent/types";
import type { AgentRun, AgentUsage, CritiqueResult, TraceStep } from "@/lib/agent/types";
import { chat, type ChatMessage, type ChatResult } from "@/lib/ai/client";
import { validateDiagnosis } from "@/lib/ai/schema";
import { toPatch } from "@/lib/engine/followup";
import { fillDiagnosisFields } from "@/lib/engine/derive-finding";
import { sources } from "@/lib/mock";
import type { MerchantProfile, SlotField } from "@/lib/types";

/** 允许模型引用的来源，只在这里定义一次 */
const ALLOWED_SOURCE_IDS = sources.map((s) => s.id);

/** 一次诊断里最多问商家几次 */
const MAX_ASKS = 2;

/* ==================== 小工具 ==================== */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

function readTokens(usage: unknown): {
  prompt: number;
  completion: number;
  total: number;
  cacheHit: number;
} {
  if (!isRecord(usage)) return { prompt: 0, completion: 0, total: 0, cacheHit: 0 };
  const prompt = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
  const completion = typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
  const total = typeof usage.total_tokens === "number" ? usage.total_tokens : prompt + completion;
  /* DeepSeek 等平台会返回上下文缓存命中数；没有就当 0 */
  const cacheHit =
  typeof usage.prompt_cache_hit_tokens === "number" ? usage.prompt_cache_hit_tokens : 0;

  return { prompt, completion, total, cacheHit };
}

function preview(value: unknown, max = 160): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/* ==================== 循环状态 ==================== */

type Limits = {
  maxRounds: number;
  maxToolCalls: number;
  tokenBudget: number;
  timeoutMs: number;
  maxReviseRounds: number;
};

interface LoopState {
  messages: ChatMessage[];
  profile: MerchantProfile;
  trace: TraceStep[];
  usage: AgentUsage;
  limits: Limits;
  startedAt: number;
  askedFields: SlotField[];
  askedThisRun: number;
}

function makeLimits(overrides: Partial<Limits> = {}): Limits {
  return { ...AGENT_LIMITS, ...overrides };
}

/* ==================== 对外入口 1：从头跑 ==================== */

export async function runAgent(
  profile: MerchantProfile,
  overrides: Partial<Limits> = {},
): Promise<AgentRun> {
  return runLoop({
    messages: [
      { role: "system", content: buildAgentSystemPrompt() },
      { role: "user", content: buildAgentUserPrompt(profile) },
    ],
    profile,
    trace: [],
    usage: { ...EMPTY_USAGE },
    limits: makeLimits(overrides),
    startedAt: Date.now(),
    askedFields: [],
    askedThisRun: 0,
  });
}

/* ==================== 对外入口 2：回答问题后续跑 ==================== */

/**
 * @param value 商家选的答案；传 null 表示「跳过这题」
 */
export async function resumeAgent(sessionId: string, value: string | null): Promise<AgentRun> {
  const session = loadSession(sessionId);

  if (!session) {
    const reason = "会话已过期，请重新发起诊断";
    return {
      status: "degraded",
      ok: false,
      trace: [],
      usage: { ...EMPTY_USAGE },
      degraded: true,
      degradedReason: reason,
      errors: [reason],
    };
  }

  /* 答案必须合法，否则当成跳过处理（不整体失败，商户体验优先） */
  const answered = value !== null && isValidAnswer(session.pendingField, value);
  dropSession(sessionId);

  const messages = [...session.messages];

  /* 先把答案写进画像，这样才能算出「还缺哪些」 */
  const patch = answered && value !== null ? toPatch(session.pendingField, value) : {};
  const profile: MerchantProfile = { ...session.profile, ...patch };

  const remaining = missingSlotFields(profile);
  const remainingText =
    remaining.length > 0 ? remaining.map((field) => slotLabel(field)).join("、") : "无";

  /* 补上那条一直没回复的 tool 消息。
     特意把「仍未填写」也塞进结果里 —— 模型看到的原始画像还是开局那句「未填」，
     不告诉它最新状态，它有概率重复问同一个字段。 */
  messages.push({
    role: "tool",
    tool_call_id: session.pendingToolCallId,
    content: JSON.stringify({
      ok: true,
      field: session.pendingField,
      value: answered && value !== null ? value : null,
      skipped: !answered,
      answeredLabel:
        answered && value !== null ? optionLabel(session.pendingField, value) : null,
      stillMissing: remaining,
      note:
        (answered
          ? "商家已回答这一项。"
          : "商家跳过了这一项，请把它写进 dataGaps 并降低相关结论的置信度。") +
        (remaining.length > 0
          ? `当前仍未填写的关键项：${remainingText}。如果其中还有会明显改变结论的，可以继续调用 ask_merchant 问（总次数上限 ${MAX_ASKS} 次）；否则调用 finish 交卷，把没补上的写进 dataGaps。`
          : "三项关键信息都齐了，请继续分析并调用 finish 交卷。"),
    }),
  });

  const run = await runLoop({
    messages,
    profile,
    trace: session.trace,
    usage: session.usage,
    limits: makeLimits(),
    /* 把「商户答题的时间」从计时里剔除：
       时钟整体前移 pauseMs，等于这段时间没发生 */
    startedAt: session.startedAt + Math.max(0, Date.now() - session.pausedAt),
    askedFields: [...session.askedFields, session.pendingField],
    askedThisRun: session.askedThisRun,
  });

  return { ...run, profilePatch: patch };
}

/* ==================== 主循环 ==================== */

async function runLoop(state: LoopState): Promise<AgentRun> {
  const { messages, limits } = state;

  /* 本轮已经因为审校退回改过几次（续跑会重新计数，这是有意的） */
  let reviseRounds = 0;

  const push = (step: Omit<TraceStep, "index">) => {
    state.trace.push({ ...step, index: state.trace.length + 1 });
  };

  const degrade = (reason: string, errors: string[] = []): AgentRun => {
    state.usage.latencyMs = Date.now() - state.startedAt;
    push({
      type: "degrade",
      name: "fallback",
      label: `降级为规则版：${reason}`,
      latencyMs: state.usage.latencyMs,
    });
    return {
      status: "degraded",
      ok: false,
      trace: state.trace,
      usage: state.usage,
      degraded: true,
      degradedReason: reason,
      errors: errors.length > 0 ? errors : [reason],
    };
  };

  const tools = [...toChatToolSpecs(), FINISH_TOOL_SPEC, ASK_TOOL_SPEC];

  /* 轮次按「整次诊断」累计，续跑不清零 ——
    否则续跑一次就能再多跑 maxRounds 轮，护栏等于失效 */
  while (state.usage.rounds < limits.maxRounds) {
    state.usage.rounds += 1;

    if (Date.now() - state.startedAt > limits.timeoutMs) {
      return degrade(`超过总超时 ${limits.timeoutMs}ms`);
    }
    if (state.usage.totalTokens > limits.tokenBudget) {
      return degrade(`超过 token 预算 ${limits.tokenBudget}`);
    }

    let result: ChatResult;
    try {
      result = await chat({ messages, tools, temperature: 0.2 });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return degrade(`模型调用失败：${message}`, [message]);
    }

    const tokens = readTokens(result.usage);
    state.usage.promptTokens += tokens.prompt;
    state.usage.completionTokens += tokens.completion;
    state.usage.totalTokens += tokens.total;
    state.usage.cacheHitTokens += tokens.cacheHit;
    state.usage.latencyMs = Date.now() - state.startedAt;
    /* 记下这次实际用的模型名，成本面板靠它查单价。
       每次成功调用都覆盖一遍：真出现换模型的情况，以最后一次为准，
       因为面板算的是「这次运行花了多少钱」。 */
    state.usage.model = result.model;

    const calls = result.message.tool_calls ?? [];
    messages.push(result.message);

    /* 情况一：没调工具，试着把正文当 JSON 收下 */
    if (calls.length === 0) {
      const text = (result.message.content ?? "").trim();
      push({
        type: "draft",
        name: "content",
        label: "模型没有调用 finish，尝试解析正文",
        latencyMs: 0,
        output: preview(text),
      });

      const checked = validateDiagnosis(safeParseJson(text), ALLOWED_SOURCE_IDS);
      if (checked.ok) {
        state.usage.latencyMs = Date.now() - state.startedAt;
        push({ type: "finish", name: "content", label: "正文通过校验，收下作为终稿", latencyMs: 0 });
        return {
          status: "done",
          ok: true,
          diagnosis: checked.value,
          trace: state.trace,
          usage: state.usage,
          degraded: false,
        };
      }
      return degrade("模型既没调工具，正文也不是合法诊断", checked.errors);
    }

    /* 情况二：逐个处理工具调用 */
    for (let index = 0; index < calls.length; index += 1) {
      const call = calls[index];
      const name = call.function.name;
      const rawArgs = call.function.arguments;

      /* ---------- ask_merchant：提问并暂停 ---------- */
      if (name === ASK_TOOL_NAME) {
        /* 先记一笔「模型想提问」——万一后面被拦掉，也能看出它试过 */
        push({
          type: "note",
          name: ASK_TOOL_NAME,
          label: "模型请求提问",
          latencyMs: 0,
          input: safeParseJson(rawArgs),
        });

        const request = parseAskRequest(safeParseJson(rawArgs));

        if (!request) {
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({
              ok: false,
              error: "field 不在允许范围内，只能问 creatorHistory / livestreamFreq / weeklyContentCount",
            }),
          });
          continue;
        }

        /* 已经填过 —— 不打扰商户 */
        const current = state.profile[request.field];
        if (current !== null && current !== undefined) {
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({
              ok: true,
              known: true,
              field: request.field,
              value: current,
              note: "这一项商家已经填过，不要重复提问，请继续分析。",
            }),
          });
          continue;
        }

        /* 已经问过（含被跳过）—— 不重复问 */
        if (state.askedFields.includes(request.field)) {
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({
              ok: true,
              skipped: true,
              field: request.field,
              note: "商家已经跳过这一项，请写进 dataGaps 并继续，不要再问。",
            }),
          });
          continue;
        }

        /* 问太多次 —— 直接拒绝 */
        if (state.askedThisRun >= MAX_ASKS) {
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({
              ok: false,
              error: `已经问过 ${MAX_ASKS} 次，不允许再提问，必须调用 finish 交卷`,
            }),
          });
          continue;
        }

        state.askedThisRun += 1;

        /* 本次消息里排在后面的工具调用，先补占位回复，否则对话结构不完整 */
        for (const rest of calls.slice(index + 1)) {
          messages.push({
            role: "tool",
            tool_call_id: rest.id,
            content: JSON.stringify({ ok: false, note: "未执行：Agent 正在等待商家回答上一个问题" }),
          });
        }

        const pending = buildPending(request);

        const sessionId = saveSession({
          messages,
          profile: state.profile,
          trace: state.trace,
          usage: state.usage,
          askedFields: state.askedFields,
          askedThisRun: state.askedThisRun,
          pendingToolCallId: call.id,
          pendingField: request.field,
          pausedAt: Date.now(),
          startedAt: state.startedAt,
        });

        push({
          type: "note",
          name: ASK_TOOL_NAME,
          label: `Agent 提问：${pending.question}`,
          latencyMs: 0,
          output: pending,
        });

        state.usage.latencyMs = Date.now() - state.startedAt;

        return {
          status: "need_input",
          ok: false,
          trace: state.trace,
          usage: state.usage,
          degraded: false,
          pending: { sessionId, field: request.field, ...pending },
        };
      }

      /* ---------- finish：交卷 ---------- */
      if (name === FINISH_TOOL_NAME) {
        const prepared = prepareDraft(safeParseJson(rawArgs), state.profile);
        if (prepared.notes.length > 0) {
          push({
            type: "note",
            name: "metrics",
            label: `指标口径修正：${prepared.notes.join("；")}`,
            latencyMs: 0,
            output: prepared.notes,
          });
        }

        const checked = validateDiagnosis(prepared.draft, ALLOWED_SOURCE_IDS);

        if (checked.ok) {
          /* 结构门过了 —— 再过语义门（Critic） */
          let critique: CritiqueResult | null = null;
          try {
            critique = await runCritic(checked.value, state.profile);
            push({
              type: "critique",
              name: "critic",
              label: critique.pass
                ? "审校通过，没有发现问题"
                : `审校发现 ${critique.issues.length} 处问题${critique.summary ? `：${critique.summary}` : ""}`,
              latencyMs: critique.latencyMs,
              output: critique,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            push({
              type: "tool_error",
              name: "critic",
              label: `审校调用失败，已跳过：${message}`,
              latencyMs: 0,
              error: message,
            });
          }

          const textIssues = critique?.issues.filter((issue) => issue.kind !== "data") ?? [];
          const dataIssues = critique?.issues.filter((issue) => issue.kind === "data") ?? [];

          const needRevise =
            critique !== null && textIssues.length > 0 && reviseRounds < limits.maxReviseRounds;

          /* 通过了，或者改不动了 —— 接受它，把问题留在结果里 */
          if (!needRevise) {
            state.usage.latencyMs = Date.now() - state.startedAt;
            push({
              type: "finish",
              name: FINISH_TOOL_NAME,
              label:
                critique && !critique.pass
                  ? `交卷（文字问题 ${textIssues.length} 处待改，数据问题 ${dataIssues.length} 处需商家核对）`
                  : "模型交卷，校验通过",
              latencyMs: 0,
              output: checked.value.headline,
            });
            return {
              status: "done",
              ok: true,
              /* 补齐卡片字段（分类/指标/摘要）。
                 模型多半不会填这三个，缺的由引擎按文字推导；
                 它自己填了的会被保留（fillDiagnosisFields 不覆盖已有值）。 */
              diagnosis: fillDiagnosisFields(checked.value),
              trace: state.trace,
              usage: state.usage,
              degraded: false,
              critique: critique ?? undefined,
            };
          }

                    /* 打回让模型改一版。
             critique 是 let 声明且在 try 里赋值，TS 穿不过 needRevise 去收窄，
             所以这里显式取一次，得到一个确定的数组。 */
             const issuesToFix = textIssues;

             reviseRounds += 1;
             push({
               type: "revise",
               name: FINISH_TOOL_NAME,
               label: `已退回模型修改（第 ${reviseRounds} 次）`,
               latencyMs: 0,
               output: issuesToFix,
             });
             messages.push({
               role: "tool",
               tool_call_id: call.id,
               content: JSON.stringify({
                 ok: false,
                 stage: "critic",
                 issues: issuesToFix,
                 hint: "审校发现下列问题。请按每条的 fix 逐条修正后重新调用 finish；只改有问题的部分，不要整体重写。",
               }),
             });
             continue;
        }

        push({
          type: "tool_error",
          name: FINISH_TOOL_NAME,
          label: `交卷不合格，已退回：${checked.errors[0] ?? "格式不符"}`,
          latencyMs: 0,
          error: checked.errors.join("；"),
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            ok: false,
            errors: checked.errors,
            hint: "请按错误列表修正后，重新调用 finish",
          }),
        });
        continue;
      }

      /* ---------- 普通数据工具 ---------- */
      state.usage.toolCalls += 1;
      if (state.usage.toolCalls > limits.maxToolCalls) {
        return degrade(`工具调用次数超过上限 ${limits.maxToolCalls}`);
      }

      const args = safeParseJson(rawArgs);
      const toolArgs = isRecord(args) ? args : {};
      const stepStart = Date.now();

      push({ type: "tool_call", name, label: `调用工具 ${name}`, input: toolArgs, latencyMs: 0 });

      try {
        const output = await runTool(name, toolArgs);
        push({
          type: "tool_result",
          name,
          label: `${name} 返回结果`,
          output,
          latencyMs: Date.now() - stepStart,
        });
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output) });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        push({
          type: "tool_error",
          name,
          label: `${name} 执行失败：${message}`,
          latencyMs: Date.now() - stepStart,
          error: message,
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ ok: false, error: message }),
        });
      }
    }
  }

  return degrade(`超过最大轮次 ${limits.maxRounds} 仍未交卷`);
}