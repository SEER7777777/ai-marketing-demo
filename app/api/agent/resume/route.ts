/**
 * 续跑入口：商家答完（或跳过）之后，带着答案接着跑
 *
 * 请求：{ sessionId: string, value: string | null }
 *   value 为 null 表示「跳过这题」
 */

import { NextResponse } from "next/server";

import { resumeAgent } from "@/lib/agent/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/* 与 lib/agent/config.ts 的 AGENT_LIMITS.timeoutMs 保持一致（见 main route 注释） */
export const maxDuration = 180;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { sessionId?: string; value?: string | null };

    if (!body?.sessionId) {
      return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    }

    const value = typeof body.value === "string" ? body.value : null;
    const run = await resumeAgent(body.sessionId, value);

    console.log(
      `[agent:resume] status=${run.status} rounds=${run.usage.rounds} ` +
        `toolCalls=${run.usage.toolCalls} tokens=${run.usage.totalTokens}`,
    );

    return NextResponse.json({ ok: true, run });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}