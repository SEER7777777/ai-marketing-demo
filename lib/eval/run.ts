/**
 * 跑批：把每条 case 喂给 Critic，对比「期望」和「实际」
 *
 * 三个指标：
 *   recall（检出率）        —— 埋的雷被抓到的比例。低了说明审校没用
 *   falsePositiveRate（误报率）—— 干净稿子被误杀的比例。高了说明审校在吓唬人
 *   accuracy（总准确率）    —— 两个一起看
 */

import { runCritic } from "@/lib/agent/critic";
import { EVAL_CASES, type EvalCase } from "@/lib/eval/cases";

export type EvalOutcome = "hit" | "miss" | "false_alarm" | "correct_pass";

export interface EvalItem {
  id: string;
  name: string;
  rule?: number;
  expectFail: boolean;
  gotFail: boolean;
  outcome: EvalOutcome;
  issueCount: number;
  /** 具体报了什么 —— 调 rubric 全靠它 */
  issues: string[];
  summary: string;
  latencyMs: number;
  error?: string;
}

export interface EvalReport {
  ranAt: string;
  total: number;
  hits: number;
  misses: number;
  falseAlarms: number;
  correctPasses: number;
  /** 埋雷被检出的比例（只在埋雷 case 上算） */
  recall: number;
  /** 干净稿被误杀的比例（只在干净 case 上算） */
  falsePositiveRate: number;
  /** (hits + correctPasses) / total */
  accuracy: number;
  items: EvalItem[];
}

function rate(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

export async function runEval(
  offset = 0,
  limit = EVAL_CASES.length,
): Promise<EvalReport> {
  const slice: EvalCase[] = EVAL_CASES.slice(offset, offset + limit);

  const items: EvalItem[] = [];

  for (const testCase of slice) {
    try {
      const critique = await runCritic(testCase.draft, testCase.profile);
      const gotFail = !critique.pass;

      const outcome: EvalOutcome = testCase.expectFail
        ? gotFail
          ? "hit"
          : "miss"
        : gotFail
          ? "false_alarm"
          : "correct_pass";

      items.push({
        id: testCase.id,
        name: testCase.name,
        rule: testCase.rule,
        expectFail: testCase.expectFail,
        gotFail,
        outcome,
        issueCount: critique.issues.length,
        issues: critique.issues.map(
          (issue) => `[${issue.severity}/${issue.kind}] ${issue.where}：${issue.problem}`,
        ),
        summary: critique.summary.slice(0, 120),
        latencyMs: critique.latencyMs,
      });
    } catch (err) {
      items.push({
        id: testCase.id,
        name: testCase.name,
        rule: testCase.rule,
        expectFail: testCase.expectFail,
        gotFail: false,
        outcome: testCase.expectFail ? "miss" : "correct_pass",
        issueCount: 0,
        issues: [],
        summary: "",
        latencyMs: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const hazardous = items.filter((item) => item.expectFail);
  const clean = items.filter((item) => !item.expectFail);

  const hits = hazardous.filter((item) => item.outcome === "hit").length;
  const misses = hazardous.length - hits;
  const falseAlarms = clean.filter((item) => item.outcome === "false_alarm").length;
  const correctPasses = clean.length - falseAlarms;

  return {
    ranAt: new Date().toISOString(),
    total: items.length,
    hits,
    misses,
    falseAlarms,
    correctPasses,
    recall: rate(hits, hazardous.length),
    falsePositiveRate: rate(falseAlarms, clean.length),
    accuracy: rate(hits + correctPasses, items.length),
    items,
  };
}