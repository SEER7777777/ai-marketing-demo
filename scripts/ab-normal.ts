/**
 * v1 vs v2 常规场景 A/B 评测（临时脚本，验完可删）
 *
 * 为什么不用 scripts/eval.mjs：
 *   它走 HTTP /api/diagnose，而路由只认环境变量里的版本，
 *   要换代就得重启 dev server —— 不想动用户正在跑的那个进程。
 *   所以这里直接调用同一套引擎代码（prompt -> 模型 -> schema -> gate），
 *   等价于路由内部做的事，但版本可以按条指定。
 *
 * 用法：npx tsx scripts/ab-normal.ts [--limit N]
 */

import fs from "node:fs";
import path from "node:path";

/**
 * 手动加载 web/.env.local。
 * Next.js 会自动读这个文件，但 tsx 直接跑脚本时没有这层，必须自己加载。
 * 只取 KEY=VALUE，忽略注释和空行，不覆盖已存在的环境变量。
 */
(function loadEnvLocal() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim();
    if (k && process.env[k] === undefined) process.env[k] = v;
  }
})();

import { callModel } from "@/lib/ai/client";
import { findForbiddenHits, gateText } from "@/lib/ai/gate";
import { getPrompt } from "@/lib/ai/prompts";
import { validateDiagnosis } from "@/lib/ai/schema";
import { prepareDraft } from "@/lib/agent/draft";
import { withDerivedRates } from "@/lib/engine/derive";
import { competitors, consumerInsights, industry, sources } from "@/lib/mock";
import { METRIC_KEYS } from "@/lib/engine/metrics";
import type { MerchantProfile } from "@/lib/types";
import { FINDING_CATEGORIES } from "@/lib/types";

const VERSIONS = ["v1", "v2"] as const;
type Version = (typeof VERSIONS)[number];

const limitArg = process.argv.indexOf("--limit");
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) || 0 : 0;

const casFile = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "eval/cases.json"), "utf8"),
) as {
  baseProfileFile: string;
  cases: { id: string; desc: string; profilePatch?: Record<string, unknown>; tags?: string[] }[];
};

const baseProfile = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "eval", casFile.baseProfileFile), "utf8"),
) as MerchantProfile;

let cases = casFile.cases;
if (LIMIT > 0) cases = cases.slice(0, LIMIT);

const ALLOWED_SOURCE_IDS = sources.map((s) => s.id);

function mergeProfile(base: MerchantProfile, patch?: Record<string, unknown>): MerchantProfile {
  const out = { ...base, ...(patch ?? {}) } as MerchantProfile;
  if (patch?.goal && typeof patch.goal === "object") {
    out.goal = { ...base.goal, ...(patch.goal as object) };
  }
  return out;
}

/* ---------- 与 eval.mjs 一致的 A 类检查 ---------- */
/**
 * A4 禁用词：以「线上真实闸门」为准，见 runCase 里的 gateText + findForbiddenHits。
 * 这里不重复判 —— 两处都判会让 A4 的失败原因分不清是哪个口径拦的。
 */

interface AutoChecks {
  A1: boolean;
  A2: boolean;
  A3: boolean;
  A4: boolean;
  A5: boolean;
  A6: boolean;
  A7: boolean;
}

interface CaseResult {
  id: string;
  version: Version;
  ok: boolean;
  checks: AutoChecks;
  errors: string[];
  latencyMs: number;
  /** 新字段填写率 */
  fieldFill: { summary: number; category: number; metricKey: number; total: number };
  /** 卡片摘要长度 vs 正文长度 */
  summaryLen: number[];
  detailLen: number[];
  headline: string;
}

const DIGIT = /[0-9]/;
const TIME_SIGNAL = /(周|天|日|月|小时|分钟|时段|午市|晚市|每天|每周|本月|本周)/;

function checkAuto(d: {
  headline?: string;
  metrics?: unknown[];
  summary?: unknown[];
  problems?: { title?: string; detail?: string; evidence?: string; sourceIds?: string[] }[];
  opportunities?: { title?: string; detail?: string; evidence?: string; sourceIds?: string[] }[];
  risks?: unknown[];
  dataGaps?: unknown[];
}): { checks: AutoChecks; errors: string[] } {
  const errors: string[] = [];
  const checks = {} as AutoChecks;

  checks.A1 = typeof d === "object" && d !== null;
  if (!checks.A1) errors.push("A1 不是对象");

  const findings = [...(d.problems ?? []), ...(d.opportunities ?? [])];
  const a2 = findings.filter(
    (f) => !f.title || !f.detail || !f.evidence || !Array.isArray(f.sourceIds) || !f.sourceIds.length,
  );
  checks.A2 = a2.length === 0;
  if (!checks.A2) errors.push(`A2 ${a2.length} 条结论字段不全`);

  const badSrc = new Set<string>();
  for (const f of findings) {
    for (const s of f.sourceIds ?? []) if (!ALLOWED_SOURCE_IDS.includes(s)) badSrc.add(s);
  }
  checks.A3 = badSrc.size === 0;
  if (!checks.A3) errors.push(`A3 白名单外来源：${[...badSrc].join(", ")}`);

  /*
   * A4 由调用方（runCase）用线上闸门 gateText + findForbiddenHits 判定，
   * 这里先置 true，不重复判。
   */
  checks.A4 = true;

  const a5: string[] = [];
  if ((d.problems ?? []).length !== 3) a5.push(`problems=${(d.problems ?? []).length}`);
  if ((d.opportunities ?? []).length !== 3) a5.push(`opportunities=${(d.opportunities ?? []).length}`);
  checks.A5 = a5.length === 0;
  if (!checks.A5) errors.push(`A5 条数：${a5.join(" ")}`);

  const signal = findings.filter((f) => {
    const t = `${f.title ?? ""} ${f.detail ?? ""} ${f.evidence ?? ""}`;
    return DIGIT.test(t) || TIME_SIGNAL.test(t);
  }).length;
  checks.A6 = signal >= 3;
  if (!checks.A6) errors.push(`A6 可执行信号 ${signal} 条（需 ≥3）`);

  const vague = ["数据不足", "需要更多信息", "进一步分析", "视情况而定"];
  const a7 = (d.dataGaps ?? []).filter((g) => vague.some((v) => String(g).includes(v)));
  checks.A7 = a7.length === 0;
  if (!checks.A7) errors.push(`A7 dataGaps 套话 ${a7.length} 条`);

  return { checks, errors };
}

/* ---------- 跑一条 ---------- */
async function runCase(
  c: { id: string; profilePatch?: Record<string, unknown> },
  version: Version,
): Promise<CaseResult> {
  const profile = withDerivedRates(mergeProfile(baseProfile, c.profilePatch));
  const prompt = getPrompt(version);
  const started = Date.now();

  let raw: unknown;
  let hint = "";
  try {
    const r = await callModel(
      prompt.buildSystemPrompt(sources),
      prompt.buildUserPrompt({ profile, industry, competitors, consumerInsights }),
    );
    const cleaned = r.text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    raw = JSON.parse(cleaned);
    hint = `${Math.round((Date.now() - started) / 1000)}s`;
  } catch (e) {
    return {
      id: c.id,
      version,
      ok: false,
      checks: { A1: false, A2: false, A3: false, A4: false, A5: false, A6: false, A7: false },
      errors: [`调用/解析失败：${hint || (e instanceof Error ? e.message : String(e))}`],
      latencyMs: Date.now() - started,
      fieldFill: { summary: 0, category: 0, metricKey: 0, total: 0 },
      summaryLen: [],
      detailLen: [],
      headline: "",
    };
  }

  const prepared = prepareDraft(raw, profile);
  const checked = validateDiagnosis(prepared.draft, ALLOWED_SOURCE_IDS);

  if (!checked.ok) {
    return {
      id: c.id,
      version,
      ok: false,
      checks: { A1: false, A2: false, A3: false, A4: false, A5: false, A6: false, A7: false },
      errors: checked.errors.slice(0, 3),
      latencyMs: Date.now() - started,
      fieldFill: { summary: 0, category: 0, metricKey: 0, total: 0 },
      summaryLen: [],
      detailLen: [],
      headline: "",
    };
  }

  const d = checked.value;
  const gate = findForbiddenHits(gateText(d));
  const { checks, errors } = checkAuto(d);
  if (gate.length > 0) {
    checks.A4 = false;
    errors.push(`A4 闸门命中：${[...new Set(gate.map((h) => h.word))].join(", ")}`);
  }

  const findings = [...d.problems, ...d.opportunities];

  return {
    id: c.id,
    version,
    ok: Object.values(checks).every(Boolean),
    checks,
    errors,
    latencyMs: Date.now() - started,
    fieldFill: {
      summary: findings.filter((f) => typeof f.summary === "string" && f.summary.length > 0).length,
      category: findings.filter((f) => typeof f.category === "string").length,
      metricKey: findings.filter((f) => typeof f.metricKey === "string").length,
      total: findings.length,
    },
    summaryLen: findings.map((f) => (f.summary ?? "").length).filter((n) => n > 0),
    detailLen: findings.map((f) => f.detail.length),
    headline: d.headline,
  };
}

/* ---------- 主流程 ---------- */
async function main() {
const results: CaseResult[] = [];
for (const c of cases) {
  // 同一个用例，v1 和 v2 各跑一次，避免跨天/跨时段的模型漂移影响对比
  for (const v of VERSIONS) {
    process.stdout.write(`  ${c.id} [${v}] ... `);
    const r = await runCase(c, v);
    results.push(r);
    console.log(r.ok ? "OK" : `FAIL(${r.errors[0]?.slice(0, 60) ?? ""})`);
  }
}

/* ---------- 汇总 ---------- */
const CHECK_KEYS: (keyof AutoChecks)[] = ["A1", "A2", "A3", "A4", "A5", "A6", "A7"];

console.log(`\n================ 总分（常规场景 ${cases.length} 条）================`);
for (const v of VERSIONS) {
  const rs = results.filter((r) => r.version === v);
  const pass = rs.filter((r) => r.ok).length;
  const avg = Math.round(rs.reduce((s, r) => s + r.latencyMs, 0) / rs.length / 1000);
  console.log(`  ${v}: 通过 ${pass}/${rs.length}　平均 ${avg}s`);
}

console.log(`\n---------------- 各检查项通过情况 ----------------`);
for (const k of CHECK_KEYS) {
  const line = VERSIONS.map((v) => {
    const rs = results.filter((r) => r.version === v);
    return `${v} ${rs.filter((r) => r.checks[k]).length}/${rs.length}`;
  }).join("　|　");
  console.log(`  ${k}  ${line}`);
}

console.log(`\n---------------- 新字段填写率（本轮核心关注） ----------------`);
for (const v of VERSIONS) {
  const rs = results.filter((r) => r.version === v && r.ok);
  const tot = rs.reduce((s, r) => s + r.fieldFill.total, 0);
  const sum = rs.reduce((s, r) => s + r.fieldFill.summary, 0);
  const cat = rs.reduce((s, r) => s + r.fieldFill.category, 0);
  const mk = rs.reduce((s, r) => s + r.fieldFill.metricKey, 0);
  const pct = (n: number) => (tot > 0 ? `${Math.round((n / tot) * 100)}%` : "n/a");
  console.log(
    `  ${v}: 结论 ${tot} 条 → summary ${sum}(${pct(sum)})　category ${cat}(${pct(cat)})　metricKey ${mk}(${pct(mk)})`,
  );
}

console.log(`\n---------------- 卡片摘要 vs 正文长度 ----------------`);
const avgOf = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
for (const v of VERSIONS) {
  const rs = results.filter((r) => r.version === v && r.ok);
  const s = rs.flatMap((r) => r.summaryLen);
  const d = rs.flatMap((r) => r.detailLen);
  console.log(`  ${v}: summary 平均 ${avgOf(s)} 字（${s.length} 条）　detail 平均 ${avgOf(d)} 字（${d.length} 条）`);
}

console.log(`\n---------------- 未通过用例明细 ----------------`);
const failed = results.filter((r) => !r.ok);
if (failed.length === 0) console.log("  无");
for (const r of failed) {
  console.log(`  ${r.id} [${r.version}] ${r.errors.slice(0, 2).join("；")}`);
}

fs.writeFileSync(
  path.join(process.cwd(), "eval/ab-normal-result.json"),
  JSON.stringify(results, null, 2),
  "utf8",
);
console.log(`\n明细已写入 eval/ab-normal-result.json`);
}

void main();
