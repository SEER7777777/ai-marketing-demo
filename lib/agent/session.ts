/**
 * 暂停会话的暂存区
 *
 * 为什么需要它：Agent 一次运行原本是「一个请求跑完」。
 * 要支持中途提问，就必须把对话历史存下来，等商家答完再接上。
 *
 * 为什么存在服务端内存而不是客户端：
 *   ① messages 里有 tool_call_id，放客户端等于让用户篡改对话剧本
 *   ② 体积小（几 KB），没必要落盘
 *   ③ 生产环境换成 Redis 即可，接口不变
 */

import type { AgentUsage, TraceStep } from "@/lib/agent/types";
import type { ChatMessage } from "@/lib/ai/client";
import type { MerchantProfile, SlotField } from "@/lib/types";

export interface SessionState {
  messages: ChatMessage[];
  profile: MerchantProfile;
  trace: TraceStep[];
  usage: AgentUsage;
  /** 已经问过（含跳过）的字段，防重复提问 */
  askedFields: SlotField[];
  /** 本轮已经问过几次 */
  askedThisRun: number;
  /** 等待回答的是哪个 tool_call */
  pendingToolCallId: string;
  /** 等待回答的是哪个字段 */
  pendingField: SlotField;
  /** 暂停那一刻的时间戳：续跑时要把这段等待「剔除」，否则算进超时 */
  pausedAt: number;
  startedAt: number;
  expiresAt: number;
}

const SESSIONS = new Map<string, SessionState>();
const TTL_MS = 10 * 60 * 1000;
const MAX_SESSIONS = 50;

/** 惰性清理：每次读写顺手扫掉过期的，不引入定时器 */
function purgeExpired(now: number) {
  for (const [id, state] of SESSIONS) {
    if (state.expiresAt <= now) SESSIONS.delete(id);
  }
}

export function saveSession(state: Omit<SessionState, "expiresAt">): string {
  const now = Date.now();
  purgeExpired(now);

  /* 上限保护：太多就丢最旧的，避免内存无限涨 */
  if (SESSIONS.size >= MAX_SESSIONS) {
    let oldestId: string | null = null;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [id, state] of SESSIONS) {
      if (state.startedAt < oldestAt) {
        oldestAt = state.startedAt;
        oldestId = id;
      }
    }
    if (oldestId) SESSIONS.delete(oldestId);
  }

  const id = `s_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  SESSIONS.set(id, { ...state, expiresAt: now + TTL_MS });
  return id;
}

export function loadSession(id: string): SessionState | null {
  purgeExpired(Date.now());
  return SESSIONS.get(id) ?? null;
}

export function dropSession(id: string) {
  SESSIONS.delete(id);
}