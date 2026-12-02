/**
 * Agent 正式入口
 *
 * 和 /api/diagnose 的区别（两个都留着，用来做现场对比）：
 *   /api/diagnose —— 单次调用，模型读现成数据写作文（基线）
 *   /api/agent    —— 多轮工具循环，模型自己查、自己算、自己交卷
 *
 * 返回约定：
 *   { ok: true,  run }            → 路由执行成功，结果看 run.ok / run.degraded
 *   { ok: false, error }          → 路由本身出错（缺参数、内部异常）
 */

import { NextResponse } from "next/server";

import { runAgent } from "@/lib/agent/runner";
import { withDerivedRates } from "@/lib/engine/derive";
import type { MerchantProfile } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** 多轮 Agent 比单次调用慢得多，给自己留足时间
 *  必须 >= lib/agent/config.ts 的 AGENT_LIMITS.timeoutMs（现为 180000），
 *  否则 Agent 自己还没超时，平台先掐断了，降级逻辑都跑不到。 */
export const maxDuration = 180;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { profile?: MerchantProfile };
    if (!body?.profile) {
      return NextResponse.json({ ok: false, error: "请求里缺少 profile" }, { status: 400 });
    }

    /* 补全派生字段（核销率、复购率、毛利率），再交给 Agent */
    const profile = withDerivedRates(body.profile);
    const run = await runAgent(profile);

    console.log(
      `[agent] ok=${run.ok} degraded=${run.degraded} rounds=${run.usage.rounds} ` +
        `toolCalls=${run.usage.toolCalls} tokens=${run.usage.totalTokens} steps=${run.trace.length}`,
    );

    return NextResponse.json({ ok: true, run });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}