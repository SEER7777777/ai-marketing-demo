/**
 * Top3 截断透明度的回归测试
 *
 * 为什么单独测这个：
 *   「只显示 3 条」是产品决定，没问题；但「不告诉用户还有别的」是信息隐瞒。
 *   这个字段一旦被误删或算错，页面上不会报错，只会让商家以为问题只有 3 个 ——
 *   和之前「缺数据被伪造成 0」属于同一类静默错误。
 *
 * 运行：node scripts/test-omitted.cjs
 */

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const cache = new Map();

function resolveSpec(spec, fromFile) {
  if (spec.startsWith("@/")) {
    const base = path.join(ROOT, spec.slice(2));
    for (const c of [`${base}.ts`, `${base}.tsx`, `${base}.json`, base]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    throw new Error(`别名解析失败：${spec}`);
  }
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [`${base}.ts`, `${base}.tsx`, `${base}.json`, base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  throw new Error(`找不到模块：${spec}`);
}

function loadModule(file) {
  if (cache.has(file)) return cache.get(file).exports;
  if (file.endsWith(".json")) {
    const mod = { exports: JSON.parse(fs.readFileSync(file, "utf8")) };
    cache.set(file, mod);
    return mod.exports;
  }
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      resolveJsonModule: true,
    },
    fileName: file,
  }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod);
  new Function("exports", "require", "module", js)(mod.exports, (s) =>
    loadModule(resolveSpec(s, file)),
  );
  return mod.exports;
}

const { diagnose } = loadModule(path.join(ROOT, "lib/engine/diagnose.ts"));
const { withDerivedRates } = loadModule(path.join(ROOT, "lib/engine/derive.ts"));
const { merchant } = loadModule(path.join(ROOT, "lib/mock.ts"));
const { validateDiagnosis } = loadModule(path.join(ROOT, "lib/ai/schema.ts"));

let pass = 0;
let fail = 0;
const failures = [];

function check(ok, label, detail = "") {
  if (ok) pass += 1;
  else {
    fail += 1;
    failures.push(`${label}${detail ? `\n     ${detail}` : ""}`);
  }
}

function run(overrides = {}) {
  return diagnose(withDerivedRates({ ...merchant, ...overrides }));
}

/* ---------- 1. 字段必须存在且数值合理 ---------- */
console.log("=== omitted 字段基本形态 ===");
{
  const r = run();
  check(r.omitted && typeof r.omitted === "object", "规则版结果必须带 omitted 字段");
  check(typeof r.omitted.problems === "number", "omitted.problems 必须是数字");
  check(typeof r.omitted.opportunities === "number", "omitted.opportunities 必须是数字");
  check(r.omitted.problems >= 0 && r.omitted.opportunities >= 0, "数值不能为负");
  check(Number.isInteger(r.omitted.problems), "omitted.problems 必须是整数");
}

/* ---------- 2. 当前商户：候选 5 条、显示 3 条 → 应报告 2 条被省略 ---------- */
console.log("=== 当前商户（候选多于 3 条）===");
{
  const r = run();
  check(
    r.problems.length === 3,
    `problems 应只显示 3 条，实际 ${r.problems.length}`,
  );
  check(
    r.omitted.problems > 0,
    "候选池超过 3 条时必须报告省略条数（否则被截掉的条目无声消失）",
    `omitted.problems=${r.omitted.problems}, 显示 ${r.problems.length} 条`,
  );

  /* 总数 = 显示的 + 省略的，必须等于候选池大小（当前是 5） */
  const total = r.problems.length + r.omitted.problems;
  check(total >= 3, `显示 + 省略 = ${total}，应 ≥ 3`);
}

/* ---------- 3. 候选不足 3 条时，省略数必须是 0 ---------- */
console.log("=== 候选不足 3 条 ===");
{
  /*
   * 全部经营数据齐全且健康 → 大部分规则不触发，候选池变小。
   * 核销率 70%（≥p75，不报）、内容每周 10 条（≥p75，不报）、
   * 直播 weekly（不报）、达人占比低（不报）。
   */
  const r = run({
    soldOrders: 1000,
    redeemedOrders: 700,
    visitedCustomers: 500,
    repeatCustomers: 200,
    weeklyContentCount: 10,
    livestreamFreq: "weekly",
    channels: [
      { id: "creator", label: "达人探店", monthlySpend: 1000, note: "" },
      { id: "content", label: "短视频自运营", monthlySpend: 3000, note: "" },
      { id: "livestream", label: "直播", monthlySpend: 3000, note: "" },
      { id: "search", label: "搜索与团购卡", monthlySpend: 2000, note: "" },
      { id: "localpush", label: "本地推", monthlySpend: 1000, note: "" },
    ],
  });

  check(
    r.omitted.problems === 0,
    `候选都在页面上时省略数应为 0，实际 ${r.omitted.problems}`,
    `显示 ${r.problems.length} 条`,
  );
  check(
    r.omitted.problems + r.problems.length <= 3,
    "候选 ≤ 3 时，显示 + 省略 不应超过 3",
  );
}

/* ---------- 4. 被截掉的确实是低优先级的 ---------- */
console.log("=== 被截掉的必须是优先级更低的 ===");
{
  const r = run();
  /* 显示的 3 条里，最低档位不能高于被截掉的（这里只能间接验证：显示的都是 medium 及以上） */
  const shownRank = { high: 3, medium: 2, low: 1 };
  const minShown = Math.min(...r.problems.map((p) => shownRank[p.severity]));
  check(
    r.omitted.problems === 0 || minShown >= 2,
    "有省略条目时，显示的 3 条不该出现 low（low 应优先被截掉）",
    `显示档位：${r.problems.map((p) => p.severity).join(",")}`,
  );
}

/* ---------- 5. 模型版不能因为有这个字段而被判失败 ---------- */
console.log("=== 模型版兼容性 ===");
{
  /*
   * 模型版返回的 JSON 里没有 omitted 字段。
   * 这个测试保证「规则版新增字段」没有连带把模型版校验搞挂 ——
   * 那是很容易发生的事：给类型加必填字段，schema 校验就会开始拒绝模型输出。
   */
  const modelOutput = {
    headline: "测试",
    metrics: [{ label: "核销率", value: "55%", hint: "低于前 25%", tone: "warn" }],
    summary: ["摘要一条"],
    problems: [
      {
        id: "p1",
        title: "问题",
        detail: "说明",
        evidence: "证据",
        severity: "high",
        sourceIds: ["src_industry_2026h1"],
      },
    ],
    opportunities: [],
    risks: [],
    dataGaps: ["缺数据"],
  };

  const result = validateDiagnosis(modelOutput, ["src_industry_2026h1"]);
  check(
    result.ok === true,
    "不含 omitted 字段的模型输出必须仍然校验通过",
    result.ok ? "" : `errors: ${result.errors.join("; ")}`,
  );
  check(
    result.ok && result.value.omitted === undefined,
    "校验后的模型版结果不应被强行塞入 omitted",
  );
}

/* ---------- 汇总 ---------- */
console.log("\n" + "=".repeat(60));
if (fail > 0) {
  console.log(`❌ ${fail} 项失败 / 共 ${pass + fail} 项\n`);
  for (const f of failures) console.log(`   ✗ ${f}`);
  process.exit(1);
}
console.log(`✅ 全部通过：${pass} 项断言 —— 被截断的条目不再无声消失`);
