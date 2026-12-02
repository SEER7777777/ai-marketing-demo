/**
 * 跑批入口（本地开发用）
 *
 *   /api/dev-eval              跑全部 20 条
 *   /api/dev-eval?offset=0&limit=6   分批跑（怕超时）
 *
 * 注意：20 条 ≈ 20 次模型调用，大约 1–2 分钟、6 万 token。
 */

import { NextResponse } from "next/server";

import { runEval } from "@/lib/eval/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const offset = Number(url.searchParams.get("offset") ?? "0");
  const limit = Number(url.searchParams.get("limit") ?? "20");

  try {
    const report = await runEval(
      Number.isFinite(offset) ? offset : 0,
      Number.isFinite(limit) ? limit : 20,
    );
    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}