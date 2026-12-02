/**
 * 临时验证路由（第 6 步会换成正式的 /api/agent）
 * 打开 http://localhost:3000/api/dev-agent 就能跑一次完整 Agent
 */

import { NextResponse } from "next/server";

import { runAgent } from "@/lib/agent/runner";
import { withDerivedRates } from "@/lib/engine/derive";
import { merchant } from "@/lib/mock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const profile = withDerivedRates(merchant);
  const run = await runAgent(profile);

  /* 服务端日志：终端里会打出这一行，方便和浏览器里的 JSON 对照 */
  console.log(
    `[agent] ok=${run.ok} degraded=${run.degraded} rounds=${run.usage.rounds} ` +
      `toolCalls=${run.usage.toolCalls} tokens=${run.usage.totalTokens} steps=${run.trace.length}`,
  );

  return NextResponse.json(run);
}