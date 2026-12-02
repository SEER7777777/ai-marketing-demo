/**
 * 模型入口（Tier 1 · 第 6 步）
 *
 * 浏览器 POST 一个 { profile } 过来，这个文件负责：
 *   1) 把画像补全（算出核销率、复购率、毛利率）
 *   2) 组装指令，调用模型
 *   3) 把模型回的文本解析成 JSON，再用检查器验一遍
 *   4) 成功就返回结果；失败就返回错误原因，并告诉浏览器"用规则版兜底"
 *
 * 这个文件运行在服务器上，所以能安全读取 .env.local 里的 Key。
 */

import { NextResponse } from "next/server";

import { prepareDraft } from "@/lib/agent/draft";
import { callModel } from "@/lib/ai/client";
import { findForbiddenHits, gateText } from "@/lib/ai/gate";
import { getActivePrompt } from "@/lib/ai/prompts";
import { validateDiagnosis } from "@/lib/ai/schema";
import { withDerivedRates } from "@/lib/engine/derive";
import { fillDiagnosisFields } from "@/lib/engine/derive-finding";
import { competitors, consumerInsights, industry, sources } from "@/lib/mock";
import type { MerchantProfile } from "@/lib/types";

/* 明确要求用 Node 环境运行；并禁止缓存，保证每次都是新结果 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const allowedSourceIds = sources.map((s) => s.id);

  try {
    const body = (await request.json()) as { profile?: MerchantProfile; promptVersion?: string };
    if (!body?.profile) {
      return NextResponse.json(
        { ok: false, errors: ["请求里缺少 profile"] },
        { status: 400 },
      );
    }

    /* 第 1 步：补全派生字段（核销率、复购率、毛利率） */
    const profile = withDerivedRates(body.profile);


    /* 版本选择：线上只认环境变量；只有显式打开覆盖开关，才允许请求方指定版本 */
    const override =
      body.promptVersion && process.env.LLM_PROMPT_OVERRIDE === "1" ? body.promptVersion : null;
    const prompt = getActivePrompt(override);

    /* 第 2 步：调模型 */
    const result = await callModel(
      prompt.buildSystemPrompt(sources),
      prompt.buildUserPrompt({ profile, industry, competitors, consumerInsights }),
    );

    const meta = {
      model: result.model,
      promptVersion: prompt.version,
      latencyMs: result.latencyMs,
      usage: result.usage ?? null,
    };

    /* 第 3 步：把文本解析成 JSON。模型常常会多包一层 markdown，这里做一次清理 */
    const cleaned = result.text
      .trim()
      .replace(/^```(?:json)?/i, "")
      .replace(/```$/, "")
      .trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return NextResponse.json({
        ok: false,
        errors: ["模型输出的不是合法 JSON"],
        rawPreview: cleaned.slice(0, 500),
        meta,
      });
    }

    /* 第 4 步：先把指标收敛成固定 4 个（和规则版、Agent 版完全同一份） */
    const prepared = prepareDraft(parsed, profile);

    /* 第 5 步：格式与来源校验 */
    const checked = validateDiagnosis(prepared.draft, allowedSourceIds);
    if (!checked.ok) {
      return NextResponse.json({
        ok: false,
        errors: checked.errors,
        rawPreview: cleaned.slice(0, 500),
        meta,
      });
    }

    /* 第 6 步：禁用词闸门（Tier 3 · 第 7 步加）
       结构合法不代表能发。这一步是确定性的代码检查，不靠模型自觉：
       命中就整份退回，前端会自动用规则版兜底。 */
    const gateHits = findForbiddenHits(gateText(checked.value));
    if (gateHits.length > 0) {
      return NextResponse.json({
        ok: false,
        errors: [
          `报告含禁用承诺词：${[...new Set(gateHits.map((h) => h.word))].join("、")}`,
        ],
        gateHits,
        rawPreview: cleaned.slice(0, 500),
        meta,
      });
    }

    /* 第 7 步：补齐卡片字段（分类标签 / 主数字键 / 卡片摘要）。
       模型通常不会写这三个字段，缺的由引擎按文字推导；
       它自己写了就保留。放在返回之前，保证前端拿到的永远是完整结构。 */
    const withFields = fillDiagnosisFields(checked.value);

    return NextResponse.json({ ok: true, diagnosis: withFields, meta });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        errors: [error instanceof Error ? error.message : String(error)],
      },
      { status: 500 },
    );
  }
}