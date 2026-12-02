/**
 * 评测脚本（Tier 2 · 第 3 步）
 *
 * 零依赖：只用 Node 自带能力（fetch / fs），不需要 pnpm install 任何东西。
 * 运行前的准备：
 *   1) 另开一个终端跑着 `pnpm dev`
 *   2) 你所在的目录必须是 `web`（也就是 package.json 所在的那层）
 *
 * 运行：node scripts/eval.mjs
 * 可选参数（顺序无关）：
 *   --out results-v1-run1.csv   指定输出文件名（默认 results.csv）
 *   --limit 5              只跑前 5 条用例（调试用）
 *   --only c01_redemption_low,c05_missing_creator_history
 *                          只跑指定 id（可用逗号分隔多个），抽查/复现单条用例时用
 *   --dump eval/readable   额外把每条用例的完整输出写成好读的 md 文件（人工打分用）
 *   --concurrency 2        同时发几个请求（默认 2；调大可能被平台限流）
 *
 * 注意：每跑一条用例就是真的一次大模型调用，会产生费用。默认并发 2 是为了别把平台打爆。
 */

import fs from "node:fs";
import path from "node:path";

/* ============================================================
   一、把命令行参数读进来
   ============================================================ */

function readArg(name, fallback) {
  /* 先把所有 --xxx 形式的参数名收集起来，这样读到 "--dump --out" 时不会把
     "--out" 当成 --dump 的值（参数顺序天生就是随便写的，不能靠位置防错）。 */
  const flagNames = new Set(process.argv.filter((a) => a.startsWith("--")));
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  if (v === undefined || flagNames.has(v)) return fallback;
  return v;
}

const OUT_FILE = readArg("out", "results.csv");
const LIMIT = Number(readArg("limit", "0")) || 0;
/* --only c05_missing_creator_history  只跑指定 id（可用逗号分隔多个）。
   抽查单条、复现单条 badcase 时用它，避免为了看一条把 12 条全打一遍。 */
const ONLY = readArg("only", "");
const ONLY_SET = new Set(
  ONLY ? ONLY.split(",").map((s) => s.trim()).filter(Boolean) : [],
);
const CONCURRENCY = Math.max(1, Number(readArg("concurrency", "2")) || 2);
const ENDPOINT = readArg("endpoint", "http://localhost:3000/api/diagnose");
const TIMEOUT_MS = Number(readArg("timeout", "120000")) || 120000;
/* --dump eval/readable  把每条用例的完整输出写成一份排好版的 md 文件，
   专门给人工打分看（CSV 里压成一行的 raw 列没法读）。不传则完全不生成。 */
const DUMP_DIR = readArg("dump", "");

/* 允许的来源 id：必须和第 2 步 rubric 的 A3 一致 */
const ALLOWED_SOURCE_IDS = [
  "src_industry_2026h1",
  "src_competitor_tracking",
  "src_consumer_survey",
  "src_platform_data",
  "src_creator_benchmark",
];

/* A4：禁用承诺词
   和服务端闸门（lib/ai/gate.ts）共用一份词表，改词只改 lib/ai/forbidden-words.json。
   以前这里是内联数组，等于"评测时禁的词"和"线上拦的词"各写各的，早晚对不上。 */
const FORBIDDEN_WORDS = JSON.parse(
  fs.readFileSync(new URL("../lib/ai/forbidden-words.json", import.meta.url), "utf8"),
).words;

/* A6：可执行信号（金额 / 时段 / 时长） */
const SIGNAL_PATTERNS = [
  /[0-9]+\s*元/, /¥\s*[0-9]/, /[0-9]+\s*块/,
  /[0-9]{1,2}:[0-9]{2}/, /午市/, /晚市/, /周末/, /工作日/, /工作日/,
  /[0-9]+\s*(天|日|周|个月|月|场|次)/,
];

/* A7：evidence 套话 */
const EMPTY_EVIDENCE = ["无", "暂无", "不适用", "n/a", "N/A"];

/* 条数范围：必须和第 1 步 prompt 里"条数要求"一致 */
const LENGTH_RULES = {
  metrics: [3, 4],
  summary: [2, 4],
  problems: [3, 3],
  opportunities: [3, 3],
  risks: [1, 3],
  dataGaps: [1, 4],
};

/* ============================================================
   二、读文件：默认画像 + 评测集
   ============================================================ */

const root = process.cwd();
const casesPath = path.join(root, "eval", "cases.json");
const basePath = path.join(root, "mock", "merchant.json");

if (!fs.existsSync(casesPath)) {
  console.error(`\n[致命错误] 找不到评测集：${casesPath}`);
  console.error("请确认你在 web 目录下运行，并且第 1 步已建好 web/eval/cases.json。\n");
  process.exit(1);
}
if (!fs.existsSync(basePath)) {
  console.error(`\n[致命错误] 找不到默认画像：${basePath}\n`);
  process.exit(1);
}

let casesDoc;
try {
  casesDoc = JSON.parse(fs.readFileSync(casesPath, "utf8"));
} catch (err) {
  console.error(`\n[致命错误] eval/cases.json 不是合法 JSON：${err.message}`);
  console.error("常见原因：多了一个逗号，或少了引号。用 VS Code 打开看红色波浪线。\n");
  process.exit(1);
}

const baseProfile = JSON.parse(fs.readFileSync(basePath, "utf8"));
let allCases = Array.isArray(casesDoc.cases) ? casesDoc.cases : [];
if (ONLY_SET.size > 0) {
  const known = new Set(allCases.map((c) => c.id));
  for (const id of ONLY_SET) {
    if (!known.has(id)) {
      console.error(`\n[致命错误] --only ${id} 在 cases.json 里找不到。`);
      console.error(`可用的 id：${[...known].join(", ")}\n`);
      process.exit(1);
    }
  }
  allCases = allCases.filter((c) => ONLY_SET.has(c.id));
}
if (LIMIT > 0) allCases = allCases.slice(0, LIMIT);

if (allCases.length === 0) {
  console.error("\n[致命错误] cases.json 里没有 cases 数组，或数组为空。\n");
  process.exit(1);
}

/* ============================================================
   三、把 profilePatch 合并到默认画像上
   ============================================================ */

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * 合并规则：
 *   - patch 里的 'goal' 做逐字段合并（只改 targetLiftRate 时，metric 保留默认值）
 *   - patch 里其他字段整体替换（channels 要改就必须 5 条都写全）
 */
function mergeProfile(base, patch) {
  const out = { ...base, ...patch };
  if (isPlainObject(patch.goal)) {
    out.goal = { ...base.goal, ...patch.goal };
  }
  return out;
}

/* ============================================================
   四、A 类自动检查
   ============================================================ */

function flatText(d) {
  const parts = [d.headline ?? ""];
  for (const m of d.metrics ?? []) parts.push(m.label ?? "", m.value ?? "", m.hint ?? "");
  for (const s of d.summary ?? []) parts.push(String(s));
  for (const f of [...(d.problems ?? []), ...(d.opportunities ?? [])]) {
    parts.push(f.title ?? "", f.detail ?? "", f.evidence ?? "");
  }
  for (const r of d.risks ?? []) parts.push(r.title ?? "", r.detail ?? "");
  for (const g of d.dataGaps ?? []) parts.push(String(g));
  return parts.join("\n");
}

function checkAuto(diagnosis) {
  const d = diagnosis;
  const checks = {};
  const errors = [];

  /* A1 JSON 合法：能走到这里说明 ok=true 且 diagnosis 是对象；再确认一次结构 */
  checks.A1 = isPlainObject(d);
  if (!checks.A1) errors.push("A1 diagnosis 不是对象");

  /* A2 字段齐全且非空 */
  const a2Problems = [];
  if (typeof d.headline !== "string" || !d.headline.trim()) a2Problems.push("headline 为空");
  for (const key of ["metrics", "summary", "problems", "opportunities", "risks", "dataGaps"]) {
    if (!Array.isArray(d[key])) a2Problems.push(`${key} 不是数组`);
  }
  for (const key of ["metrics", "summary", "problems", "opportunities"]) {
    if (Array.isArray(d[key]) && d[key].length === 0) a2Problems.push(`${key} 为空数组`);
  }
  checks.A2 = a2Problems.length === 0;
  if (!checks.A2) errors.push(`A2 ${a2Problems.join("；")}`);

  /* A3 sourceIds 白名单 */
  const badSources = new Set();
  for (const item of [...(d.problems ?? []), ...(d.opportunities ?? []), ...(d.risks ?? [])]) {
    for (const sid of item?.sourceIds ?? []) {
      if (!ALLOWED_SOURCE_IDS.includes(sid)) badSources.add(sid);
    }
  }
  checks.A3 = badSources.size === 0;
  if (!checks.A3) errors.push(`A3 引用了白名单外的来源：${[...badSources].join(", ")}`);

  /* A4 禁用词 */
  const text = flatText(d);
  const hitWords = FORBIDDEN_WORDS.filter((w) => text.includes(w));
  checks.A4 = hitWords.length === 0;
  if (!checks.A4) errors.push(`A4 出现禁用承诺词：${hitWords.join(", ")}`);

  /* A5 条数范围 */
  const a5Problems = [];
  for (const [key, [lo, hi]] of Object.entries(LENGTH_RULES)) {
    const n = Array.isArray(d[key]) ? d[key].length : -1;
    if (n < lo || n > hi) a5Problems.push(`${key}=${n}（要求 ${lo}-${hi}）`);
  }
  checks.A5 = a5Problems.length === 0;
  if (!checks.A5) errors.push(`A5 条数超范围：${a5Problems.join("；")}`);

  /* A6 可执行信号：problems + opportunities 里至少 3 条带数字/时段/时长 */
  const findings = [...(d.problems ?? []), ...(d.opportunities ?? [])];
  let signalCount = 0;
  for (const f of findings) {
    const t = `${f?.detail ?? ""}\n${f?.evidence ?? ""}`;
    if (SIGNAL_PATTERNS.some((re) => re.test(t))) signalCount += 1;
  }
  checks.A6 = signalCount >= 3;
  if (!checks.A6) errors.push(`A6 带可执行信号的结论只有 ${signalCount} 条（要求 ≥3）`);

  /* A7 evidence 非套话 */
  const a7Problems = [];
  findings.forEach((f, i) => {
    const e = String(f?.evidence ?? "").trim();
    if (e.length < 15) a7Problems.push(`第 ${i + 1} 条 evidence 过短`);
    else if (EMPTY_EVIDENCE.some((w) => e === w)) a7Problems.push(`第 ${i + 1} 条 evidence 是占位词`);
  });
  checks.A7 = a7Problems.length === 0;
  if (!checks.A7) errors.push(`A7 ${a7Problems.join("；")}`);

  return { checks, errors };
}

/* ============================================================
   五、错误处理用的工具
   ============================================================ */

function describeError(err) {
  const msg = err?.message ?? String(err);
  const code = err?.cause?.code ?? err?.code;

  if (code === "ECONNREFUSED" || msg.includes("ECONNREFUSED")) {
    return {
      fatal: true,
      text: `连不上 ${ENDPOINT}。dev server 没有在跑。请到另一个终端执行 pnpm dev，等它显示 Local: http://localhost:3000 之后再跑本脚本。`,
    };
  }
  if (err?.name === "AbortError") {
    return { fatal: false, text: `超过 ${TIMEOUT_MS} 毫秒没有响应（模型太慢或该条输入太长）` };
  }
  if (msg.includes("fetch failed")) {
    return { fatal: true, text: `网络层失败：${msg}。优先确认 pnpm dev 是否在运行（当前请求的是 ${ENDPOINT}）。` };
  }
  return { fatal: false, text: msg };
}

/** 把一条用例跑完，永远返回一个结果对象，不会往外抛异常 */
async function runCase(testCase) {
  const startedAt = Date.now();
  const base = {
    id: testCase.id ?? "(无 id)",
    desc: testCase.desc ?? "",
    tags: Array.isArray(testCase.tags) ? testCase.tags.join(" / ") : "",
    latencyMs: 0,
    checks: {},
    errors: [],
    headline: "",
    counts: "",
  };

  try {
    const profile = mergeProfile(baseProfile, testCase.profilePatch ?? {});

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    let res;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    base.latencyMs = Date.now() - startedAt;
    const rawText = await res.text();

    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      base.errors.push(`接口返回的不是 JSON（HTTP ${res.status}）：${rawText.slice(0, 120)}`);
      base.headline = rawText.slice(0, 60);
      base.checks = { A1: false, A2: false, A3: false, A4: false, A5: false, A6: false, A7: false };
      return base;
    }

    if (!res.ok || data?.ok !== true || !data?.diagnosis) {
      const apiErrors = Array.isArray(data?.errors) ? data.errors : ["接口没有给出原因"];
      base.errors.push(`接口返回失败（HTTP ${res.status}）：${apiErrors.join("；")}`);
      base.headline = String(data?.rawPreview ?? "").slice(0, 60);
      base.checks = { A1: false, A2: false, A3: false, A4: false, A5: false, A6: false, A7: false };
      base.data = data;   /* 让 --dump 也能写出失败用例的原因 */
      return base;
    }

    const diagnosis = data.diagnosis;
    /* 完整响应留一份，供 --dump 生成好读的 md 文件 */
    base.data = data;
    /* 真实使用的模型 / prompt 版本 / 服务端耗时，记进 CSV 便于追溯 */
    base.model = data?.meta?.model ?? "";
    base.promptVersion = data?.meta?.promptVersion ?? "";
    base.serverLatencyMs = data?.meta?.latencyMs ?? "";
    base.headline = String(diagnosis.headline ?? "").slice(0, 60);
    base.counts = `m${(diagnosis.metrics ?? []).length}/s${(diagnosis.summary ?? []).length}/p${(diagnosis.problems ?? []).length}/o${(diagnosis.opportunities ?? []).length}/r${(diagnosis.risks ?? []).length}/g${(diagnosis.dataGaps ?? []).length}`;

    const { checks, errors } = checkAuto(diagnosis);
    base.checks = checks;
    base.errors = errors;
    /* 把完整输出也记下来：第 5 步人工打分、第 6 步归因都要看全文，
       否则只能看到 headline 那 60 字，B2「依据充分性」根本没法打。 */
    base.rawData = JSON.stringify(diagnosis);
    return base;
  } catch (err) {
    base.latencyMs = base.latencyMs || Date.now() - startedAt;
    const info = describeError(err);
    base.errors.push(info.text);
    if (info.fatal) base.fatal = true;
    return base;
  }
}

/* ============================================================
   六、并发池：同时最多跑 N 条
   ============================================================ */

async function runAll(list, concurrency, onDone) {
  const results = new Array(list.length);
  let next = 0;
  let stopped = false;

  async function worker() {
    while (true) {
      if (stopped) return;            /* 熔断：已经确定是连接问题，不再发新请求 */
      const i = next;
      next += 1;
      if (i >= list.length) return;
      const r = await runCase(list[i]);
      results[i] = r;
      if (r.fatal) stopped = true;    /* dev server 没起来时，不必把 12 条都试一遍 */
      onDone(r, i, list.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return results;
}

/* ============================================================
   七、写 CSV
   ============================================================ */

function csvCell(value) {
  const s = value === undefined || value === null ? "" : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/* ============================================================
   七之二、可选：把完整输出写成好读的 md 文件
   （--dump 目录名；CSV 里压成一行的 raw 列没法读，人也很难对上来）
   ============================================================ */

function flatten(v) {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(flatten).filter(Boolean).join("；");
  if (typeof v === "object") {
    return Object.entries(v).map(([k, x]) => `${k}=${flatten(x)}`).join(" / ");
  }
  return String(v);
}

function renderCase(data, testCase) {
  const d = data?.diagnosis ?? {};
  const meta = data?.meta ?? {};
  const fence = "```";
  const caseId = testCase.id ?? "(无 id)";

  const lines = [];
  lines.push(`# ${caseId}`);
  lines.push("");
  lines.push(`- 用例说明：${testCase.desc ?? "（无）"}`);
  lines.push(`- 标签：${Array.isArray(testCase.tags) ? testCase.tags.join(" / ") : "（无）"}`);
  lines.push(`- 模型：${meta.model ?? "?"}　prompt 版本：${meta.promptVersion ?? "?"}　服务端耗时：${meta.latencyMs ?? "?"} ms`);
  lines.push(`- 接口返回：ok = ${data?.ok}`);
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("> 下面是按字段整理好的内容。**打分时按 B1/B2/B3 三个维度读对应区块**，");
  lines.push("> 不用自己在一堆 JSON 里找。文件最后还有原始 JSON 备份。");
  lines.push("");
  lines.push(`## headline（一句话结论）`);
  lines.push("");
  lines.push(d.headline ? String(d.headline) : "（空）");
  lines.push("");

  lines.push(`## metrics（指标卡，共 ${(d.metrics ?? []).length} 条）`);
  lines.push("");
  for (const [i, m] of (d.metrics ?? []).entries()) {
    lines.push(`${i + 1}. **${m?.label ?? "?"}**：${m?.value ?? "?"}（tone=${m?.tone ?? "?"}）`);
    if (m?.hint) lines.push(`   - 解读：${m.hint}`);
  }
  lines.push("");

  lines.push(`## summary（诊断摘要，共 ${(d.summary ?? []).length} 条）`);
  lines.push("");
  for (const s of (d.summary ?? [])) lines.push(`- ${s}`);
  lines.push("");

  lines.push("---");
  lines.push("");
  lines.push("## problems（问题，打分重点：看 detail 和 evidence）");
  lines.push("");
  for (const [i, p] of (d.problems ?? []).entries()) {
    lines.push(`### problems[${i}]　${p?.title ?? "?"}　（severity=${p?.severity ?? "?"}　id=${p?.id ?? "?"}）`);
    lines.push("");
    lines.push(`- **detail**：${p?.detail ?? "（空）"}`);
    lines.push(`- **evidence**：${p?.evidence ?? "（空）"}`);
    lines.push(`- sourceIds：${(p?.sourceIds ?? []).join(", ") || "（空）"}`);
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push("## opportunities（机会点，打分重点：看 detail 和 evidence）");
  lines.push("");
  for (const [i, o] of (d.opportunities ?? []).entries()) {
    lines.push(`### opportunities[${i}]　${o?.title ?? "?"}　（severity=${o?.severity ?? "?"}　id=${o?.id ?? "?"}）`);
    lines.push("");
    lines.push(`- **detail**：${o?.detail ?? "（空）"}`);
    lines.push(`- **evidence**：${o?.evidence ?? "（空）"}`);
    lines.push(`- sourceIds：${(o?.sourceIds ?? []).join(", ") || "（空）"}`);
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push(`## risks（风险，共 ${(d.risks ?? []).length} 条）`);
  lines.push("");
  for (const [i, r] of (d.risks ?? []).entries()) {
    lines.push(`${i + 1}. **${r?.title ?? "?"}**（id=${r?.id ?? "?"}）`);
    lines.push(`   - detail：${r?.detail ?? "（空）"}`);
    lines.push(`   - sourceIds：${(r?.sourceIds ?? []).join(", ") || "（空）"}`);
  }
  lines.push("");

  lines.push(`## dataGaps（还缺哪些数据，共 ${(d.dataGaps ?? []).length} 条）`);
  lines.push("");
  for (const g of (d.dataGaps ?? [])) lines.push(`- ${g}`);
  lines.push("");

  if (data?.ok !== true) {
    lines.push("---");
    lines.push("");
    lines.push("## ⚠️ 这条用例没有拿到合格输出（A1 未过）");
    lines.push("");
    lines.push(`- errors：${flatten(data?.errors) || "（接口没给原因）"}`);
    lines.push(`- rawPreview：${data?.rawPreview ?? "（无）"}`);
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push("## 原始 JSON（备份，需要核对字段时才看）");
  lines.push("");
  lines.push(fence + "json");
  lines.push(JSON.stringify(d, null, 2));
  lines.push(fence);
  lines.push("");
  return lines.join("\n");
}

function writeDumps(results, list, dirRel) {
  const outDir = path.join(root, dirRel);
  fs.mkdirSync(outDir, { recursive: true });

  const pad = String(list.length).length;
  let written = 0;
  let skipped = 0;

  for (let i = 0; i < list.length; i += 1) {
    const r = results[i];
    const testCase = list[i];
    if (!r || !r.data) {
      skipped += 1;
      continue;
    }
    const caseId = testCase.id ?? `case-${i + 1}`;
    const fileName = `${String(i + 1).padStart(pad, "0")}-${caseId}.md`;
    const content = [
      `<!-- 自动生成：scripts/eval.mjs --dump ${dirRel} -->`,
      `<!-- 用例 ${i + 1}/${list.length}：${caseId} -->`,
      "",
      renderCase(r.data, testCase),
    ].join("\n");
    fs.writeFileSync(path.join(outDir, fileName), content, "utf8");
    written += 1;
  }

  return { outDir, written, skipped };
}

const CSV_HEADER = [
  "id", "desc", "tags",
  "pass", "failed_checks", "errors",
  "latency_ms", "model", "prompt_version", "server_latency_ms",
  "headline", "counts", "raw",
  "human_specific", "human_evidence", "human_goal", "human_note",
];

function toCsvRow(r) {
  const checkKeys = Object.keys(r.checks ?? {}).sort();
  const passedAll = checkKeys.length > 0 && checkKeys.every((k) => r.checks[k] === true);
  const failed = checkKeys.filter((k) => r.checks[k] !== true);

  return [
    r.id, r.desc, r.tags,
    passedAll ? "Y" : "N",
    checkKeys.map((k) => `${k}:${r.checks[k] ? "Y" : "N"}`).join(" "),
    failed.length === 0 ? "" : r.errors.join(" | "),
    r.latencyMs, r.model ?? "", r.promptVersion ?? "", r.serverLatencyMs ?? "",
    r.headline, r.counts, r.rawData ?? "",
    "", "", "", "",   /* 这 4 列留空，等第 5 步人工打分时手工填 */
  ].map(csvCell).join(",");
}

/* ============================================================
   八、主流程
   ============================================================ */

const CHECK_KEYS = ["A1", "A2", "A3", "A4", "A5", "A6", "A7"];

console.log("");
console.log("========================================");
console.log(" AI 诊断输出评测");
console.log("========================================");
console.log(` 评测集：${path.relative(root, casesPath)}（${allCases.length} 条用例）`);
console.log(` 接口：  ${ENDPOINT}`);
console.log(` 并发：  ${CONCURRENCY}（每跑一条 = 一次真实模型调用，会产生费用）`);
console.log("----------------------------------------");

const rawResults = await runAll(allCases, CONCURRENCY, (r, i, total) => {
  const checkKeys = Object.keys(r.checks ?? {});
  const ok = checkKeys.length > 0 && checkKeys.every((k) => r.checks[k] === true);
  const mark = ok ? "通过" : "未通过";
  console.log(` [${String(i + 1).padStart(2, " ")}/${total}] ${r.id}  ${mark}  ${r.latencyMs}ms`);
  if (!ok) {
    for (const e of r.errors.slice(0, 3)) console.log(`        ↳ ${e}`);
  }
});

/* 熔断发生时，后面没跑的用例是 undefined，这里只保留真正跑过的 */
const results = rawResults.filter((r) => r !== undefined);
const skipped = rawResults.length - results.length;

/* 如果第一条就是"连不上 dev server"，没必要把整个评测跑完 */
if (results.some((r) => r.fatal) || results.length === 0) {
  console.log("");
  console.log("检测到 dev server 连接问题，已停止（后面的用例没有发请求，不会产生费用）。");
  console.log(`请先在另一个终端跑 pnpm dev，等它显示 Local: http://localhost:3000 之后，再重跑本脚本。`);
  console.log(`（如果 dev 跑在别的端口，用 --endpoint 指定，例如 --endpoint http://localhost:3001/api/diagnose）`);
  process.exit(1);
}
if (skipped > 0) {
  console.log("");
  console.log(`注意：有 ${skipped} 条用例因为连接问题被跳过，本次统计只基于跑过的 ${results.length} 条。`);
}

/* ---- 统计 ---- */
const total = results.length;
const passed = results.filter((r) => {
  const keys = Object.keys(r.checks ?? {});
  return keys.length > 0 && keys.every((k) => r.checks[k] === true);
});
const failedCases = results.filter((r) => !passed.includes(r));

const passRate = total === 0 ? 0 : (passed.length / total) * 100;
const avgLatency = total === 0 ? 0 : Math.round(results.reduce((s, r) => s + (r.latencyMs || 0), 0) / total);
const maxLatency = results.reduce((s, r) => Math.max(s, r.latencyMs || 0), 0);

/* 每个 A 检查项各自的通过数，用来定位"主要错在哪一类" */
const perCheck = {};
for (const k of CHECK_KEYS) {
  const ran = results.filter((r) => k in (r.checks ?? {}));
  const ok = ran.filter((r) => r.checks[k] === true);
  perCheck[k] = { ok: ok.length, ran: ran.length };
}

/* 失败原因分类：按关键字粗分，方便第 6 步归因 */
const reasonBuckets = {
  "格式/接口失败": 0,
  "来源问题": 0,
  "禁用词": 0,
  "条数不符": 0,
  "建议太空泛": 0,
  "依据不充分": 0,
};
for (const r of failedCases) {
  const text = r.errors.join(" | ");
  let hit = false;
  if (/不是 JSON|接口返回失败|diagnosis 不是对象|不是数组|为空/.test(text)) { reasonBuckets["格式/接口失败"] += 1; hit = true; }
  if (/A3/.test(text)) { reasonBuckets["来源问题"] += 1; hit = true; }
  if (/A4/.test(text)) { reasonBuckets["禁用词"] += 1; hit = true; }
  if (/A5/.test(text)) { reasonBuckets["条数不符"] += 1; hit = true; }
  if (/A6/.test(text)) { reasonBuckets["建议太空泛"] += 1; hit = true; }
  if (/A7/.test(text)) { reasonBuckets["依据不充分"] += 1; hit = true; }
  if (!hit) reasonBuckets["格式/接口失败"] += 1;
}

/* ---- 看板 ---- */
console.log("");
console.log("================ 总分看板 ================");
console.log(` 用例总数：      ${total}`);
console.log(` 自动检查通过：  ${passed.length}`);
console.log(` 自动检查未通过：${failedCases.length}`);
console.log(` 自动通过率：    ${passRate.toFixed(1)}%`);
console.log(` 平均耗时：      ${avgLatency} ms（最慢 ${maxLatency} ms）`);
console.log("----------------------------------------");
console.log(" 各检查项通过情况：");
for (const k of CHECK_KEYS) {
  const { ok, ran } = perCheck[k];
  const bar = ran === 0 ? "（未运行）" : `${ok}/${ran}`;
  console.log(`   ${k}  ${bar}`);
}
console.log("----------------------------------------");
console.log(" 未通过用例：");
if (failedCases.length === 0) {
  console.log("   （无）");
} else {
  for (const r of failedCases) {
    const bad = Object.keys(r.checks ?? {}).filter((k) => r.checks[k] !== true);
    console.log(`   - ${r.id}  未过项：${bad.join(",") || "无"}`);
  }
}
console.log("----------------------------------------");
console.log(" 失败原因粗分类（用于第 6 步归因）：");
for (const [k, v] of Object.entries(reasonBuckets)) {
  if (v > 0) console.log(`   ${k}：${v} 条`);
}
console.log("========================================");

/* ---- 写 CSV ---- */
const outPath = path.join(root, "eval", OUT_FILE);
const lines = [CSV_HEADER.join(","), ...results.map(toCsvRow)];
fs.writeFileSync(outPath, "\ufeff" + lines.join("\r\n") + "\r\n", "utf8");

console.log("");
console.log(`明细已写入：${outPath}`);
console.log(`最后 4 列（human_specific / human_evidence / human_goal / human_note）留空，等第 5 步人工打分时手填。`);
console.log("用 Excel 双击打开这个文件即可；如果中文乱码，改用 VS Code 打开。");

/* ---- 可选：写好读的 md 文件（人工打分用） ---- */
if (DUMP_DIR) {
  const { outDir, written, skipped } = writeDumps(rawResults, allCases, DUMP_DIR);
  console.log("");
  console.log(`好读版已写入：${outDir}`);
  console.log(`  共 ${written} 份（文件名按用例顺序编号），${skipped > 0 ? `${skipped} 条因没有响应数据而跳过；` : ""}按编号顺序读，每份里 detail / evidence 都是分开列好的。`);
}
console.log("");
