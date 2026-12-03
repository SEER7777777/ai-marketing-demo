/**
 * Agent 的公共数据契约
 *
 * 这个文件只放「类型」，不放逻辑、不读环境变量、不发请求 ——
 * 这样浏览器端和服务端都能安全 import 它。
 */

import type { DiagnosisResult, MerchantProfile, SlotField } from "@/lib/types";

/* ==================== 一、工具 ==================== */

/** 给模型看的参数说明（function calling 的 parameters 字段） */
export interface ToolParameters {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

/**
 * 一把工具。
 *
 * 注意 run 的入参是 Record<string, unknown>，不是某个具体类型：
 * 模型传过来的参数是「不可信的 JSON」，每把工具必须自己解析和校验。
 */
export interface AgentTool {
  name: string;
  description: string;
  parameters: ToolParameters;
  run: (args: Record<string, unknown>) => unknown | Promise<unknown>;
  fallback?: (args: Record<string, unknown>) => unknown;
}

/** 工具注册表：按名字查工具 */
export type ToolRegistry = Record<string, AgentTool>;

/* ==================== 二、过程记录（Trace） ==================== */

export type TraceStepType =
  | "tool_call" // 模型决定调某个工具
  | "tool_result" // 工具返回了结果
  | "tool_error" // 工具报错或被兜底
  | "draft" // 模型交出草稿
  | "critique" // Critic 审校
  | "note" // 口径修正、提问等说明
  | "revise" // 模型按意见改写
  | "finish" // 终稿通过
  | "degrade"; // 降级成规则版

export interface TraceStep {
  index: number;
  type: TraceStepType;
  name: string;
  label: string;
  input?: unknown;
  output?: unknown;
  latencyMs: number;
  tokens?: number;
  error?: string;
}

/* ==================== 三、用量与最终结果 ==================== */

export interface AgentUsage {
  rounds: number;
  toolCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** 其中命中上下文缓存的输入 token（平台没返回就是 0） */
  cacheHitTokens: number;
  latencyMs: number;
  /**
   * 这次运行实际用的模型名，由第一次模型调用的返回里取。
   * 为什么记在 usage 里而不是 AgentRun 顶层：
   *   ① 续跑（resume）时 usage 跟会话一起存，模型名能自动带过来，不用另存一份；
   *   ② 成本面板只需要「模型名 + token」两样东西，放一起少传一个字段。
   * 一次都没调成模型（比如第一轮就超时降级）时是 null —— 拿不到就别瞎猜。
   */
  model: string | null;
}

/**
 * 运行的三态。
 * done       = 拿到合格终稿
 * need_input = 暂停，等商家回答（Agent 主动提问）
 * degraded   = 走不下去，退回规则版
 */
export type AgentStatus = "done" | "need_input" | "degraded";

/** 需要商家回答的一个问题 */
export interface PendingQuestion {
  /** 续跑凭证 */
  sessionId: string;
  /** 对应哪个字段（前端用它回填表单） */
  field: SlotField;
  question: string;
  why: string;
  options: { label: string; value: string }[];
}

/** 审校发现的一处问题 */
export interface CritiqueIssue {
  id: string;
  severity: "high" | "medium" | "low";
    /**
   * text = 改几句话就能解决（表述、承诺、方向）
   * data = 必须商家改数据才能解决（矛盾、引用不存在的数据、来源对不上）
   */
    kind: "text" | "data";
    /** 出问题的是哪一条（条目 id 或标题） */
    where: string;
  problem: string;
  fix: string;
}

/** 审校结果 */
export interface CritiqueResult {
  pass: boolean;
  summary: string;
  issues: CritiqueIssue[];
  latencyMs: number;
}


export interface AgentRun {
  /** 三态，前端优先读这个 */
  status: AgentStatus;
  /** 兼容旧判断：status === "done" 时为 true */
  ok: boolean;
  diagnosis?: DiagnosisResult;
  trace: TraceStep[];
  usage: AgentUsage;
  /** 兼容旧判断：status === "degraded" 时为 true */
  degraded: boolean;
  degradedReason?: string;
  errors?: string[];
  /** status === "need_input" 时才有 */
  pending?: PendingQuestion;
  /** 商家回答后需要回填到表单的字段（续跑才有） */
  profilePatch?: Partial<MerchantProfile>;
  /** 审校结果（Critic 跑过才有） */
  critique?: CritiqueResult;
}

/** 一份空的用量记录，避免各处重复写字面量 */
export const EMPTY_USAGE: AgentUsage = {
  rounds: 0,
  toolCalls: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  cacheHitTokens: 0,
  latencyMs: 0,
  /* 还没调过模型，所以没有模型名。成本面板会把它算进「未配置价格」，不会算成 ¥0 */
  model: null,
};
