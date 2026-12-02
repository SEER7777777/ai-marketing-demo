/**
 * 临时验证路由（第 6 步建好 /api/agent 后会删掉）
 *
 *   /api/dev-tool-test?direct=1  → 不进模型，把每条样例都跑一遍，逐个核对数字
 *   /api/dev-tool-test           → 让模型对着真实工具清单做决策，看它选哪个
 */

import { NextResponse } from "next/server";

import { AGENT_TOOLS, runTool, toChatToolSpecs } from "@/lib/agent/tools";
import { chat } from "@/lib/ai/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SampleCase {
  tool: string;
  label: string;
  args: Record<string, unknown>;
}

/** 每条样例都在验一件事，不看数字等于没验 */
const CASES: SampleCase[] = [
  {
    tool: "get_industry_benchmark",
    label: "查行业基准（预期 matched=true，benchmarks 长度 8）",
    args: { industry: "餐饮-烤肉", city: "深圳" },
  },
  {
    tool: "get_competitor_scan",
    label: "扫 3 公里竞品（预期 total=3，A 家直播 8 场）",
    args: { radius_km: 3 },
  },
  {
    tool: "get_consumer_insights",
    label: "筛「复购」洞察（预期 total=1，命中 ins_4）",
    args: { keyword: "复购" },
  },
  {
    tool: "calc_metrics",
    label: "算全套派生指标（预期毛利率 0.6、核销率 0.55、复购率 0.18）",
    args: {
      monthly_budget: 20000,
      avg_ticket: 120,
      cost_per_order: 48,
      sold_orders: 1000,
      redeemed_orders: 550,
      visited_customers: 500,
      repeat_customers: 90,
      creator_spend: 9000,
    },
  },
  {
    tool: "extract_slots_from_note",
    label: "备注能被规则认出（预期 unmatched 为空）",
    args: {
      creator_note: "合作 6 位腰部达人，内容质量不稳定",
      livestream_note: "每月 1-2 场，店员兼职出镜",
      content_note: "每周 2-3 条，以门店实拍为主",
    },
  },
  {
    tool: "extract_slots_from_note",
    label: "备注认不出（预期 unmatched 含 creatorHistory —— 这正是 Agent 要补的洞）",
    args: { creator_note: "上个月找了 4 个博主探店，效果一般" },
  },
];

export async function GET(request: Request) {
  const url = new URL(request.url);

  /* ---------- 模式 A：直接跑工具，不经过模型 ---------- */
  if (url.searchParams.get("direct") === "1") {
    const samples: unknown[] = [];

    for (const item of CASES) {
      try {
        samples.push({
          tool: item.tool,
          label: item.label,
          ok: true,
          args: item.args,
          result: await runTool(item.tool, item.args),
        });
      } catch (err) {
        samples.push({
          tool: item.tool,
          label: item.label,
          ok: false,
          args: item.args,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return NextResponse.json({
      mode: "direct",
      toolCount: Object.keys(AGENT_TOOLS).length,
      caseCount: CASES.length,
      specs: toChatToolSpecs(),
      samples,
    });
  }

  /* ---------- 模式 B：让模型对着真实工具清单决策 ---------- */
  try {
    const result = await chat({
      messages: [
        {
          role: "system",
          content:
            "你是抖音生活服务营销诊断助手。你没有内置数据：任何行业数字都必须调用工具查询，" +
            "任何计算都必须调用 calc_metrics，绝对不许自己心算或编造数值。",
        },
        {
          role: "user",
          content:
            "深圳一家烤肉店，月预算 2 万，客单价 120，每单变动成本 48，月售出 1000 单核销 550 单，" +
            "90 天到店 500 人复购 90 人，达人花了 9000。帮我算一下这家店现在的实际毛利和核销水平，并判断 ROI 大概在什么区间。",
        },
      ],
      tools: toChatToolSpecs(),
    });

    return NextResponse.json({
      mode: "model",
      finishReason: result.finishReason,
      toolCalls: result.message.tool_calls ?? [],
      content: result.message.content,
      model: result.model,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}