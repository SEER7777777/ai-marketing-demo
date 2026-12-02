/**
 * 临时测试入口（第 9-2 步会删）
 *
 * 第一步：GET /api/dev-agent-ask
 *   → 用「三个字段都为空」的画像跑一次，预期 status = "need_input"
 *   → 记下返回里的 pending.sessionId
 *
 * 第二步：GET /api/dev-agent-ask?sessionId=xxx&value=ongoing
 *   → 带着答案续跑，预期 status = "done"
 *   （value 传 skip 表示跳过这题）
 */

import { NextResponse } from "next/server";

import { resumeAgent, runAgent } from "@/lib/agent/runner";
import { withDerivedRates } from "@/lib/engine/derive";
import { merchant } from "@/lib/mock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("sessionId");

  if (sessionId) {
    const rawValue = url.searchParams.get("value");
    const value = rawValue === null || rawValue === "" || rawValue === "skip" ? null : rawValue;
    const run = await resumeAgent(sessionId, value);
    return NextResponse.json({ mode: "resume", value, run });
  }

  /* 刻意把三个字段清空，模拟「商户没填」 */
  const profile = withDerivedRates({
    ...merchant,
    creatorHistory: null,
    livestreamFreq: null,
    weeklyContentCount: null,
  });

  const run = await runAgent(profile);
  return NextResponse.json({ mode: "start", run });
}