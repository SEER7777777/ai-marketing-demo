/**
 * 严重度定档的单元测试（lib/severity.ts）
 *
 * 为什么必须单测：
 *   定档函数是纯函数，但它的输入来自业务数据，边界条件多且不直观 ——
 *   尤其「种草 70% / 承接 30% 差值算出来是 0.39999999999999997」这种，
 *   在页面上怎么看都是 40 个百分点，只有断言能钉住。
 *
 * 运行：node scripts/test-severity.cjs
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

const S = loadModule(path.join(ROOT, "lib/severity.ts"));

let pass = 0;
let fail = 0;
const failures = [];

function eq(actual, expected, label) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    pass += 1;
  } else {
    fail += 1;
    failures.push(`${label}\n     期望: ${JSON.stringify(expected)}\n     实际: ${JSON.stringify(actual)}`);
  }
}

function section(name) {
  console.log(`\n=== ${name} ===`);
}

/* ---------- 1. 排序与 Top N ---------- */
section("排序与 Top N");
const F = (id, severity) => ({ id, severity });

eq(
  S.topBySeverity([F("a", "low"), F("b", "high"), F("c", "medium")], 3).map((x) => x.id),
  ["b", "c", "a"],
  "三档按 high→medium→low 排序",
);
eq(
  S.topBySeverity([F("a", "medium"), F("b", "medium")], 2).map((x) => x.id),
  ["a", "b"],
  "同档保持原顺序（稳定排序）",
);
eq(S.topBySeverity([F("a", "high")], 3).length, 1, "条数不足 n 时不补位");
eq(S.topBySeverity([], 3).length, 0, "空数组");
eq(
  S.topBySeverity([F("l1", "low"), F("l2", "low"), F("h", "high"), F("m", "medium")], 2).map(
    (x) => x.id,
  ),
  ["h", "m"],
  "超过 n 时砍掉 low",
);

const notMutated = [F("x", "low"), F("y", "high")];
const snapshot = JSON.stringify(notMutated);
S.topBySeverity(notMutated, 3);
eq(JSON.stringify(notMutated), snapshot, "不修改入参数组");

/* ---------- 2. 按行业基准定档（better = high） ---------- */
section("按行业基准定档 · 越高越好（核销率）");
const redemption = { p50: 0.46, p75: 0.62, better: "high" };

eq(S.severityFromBenchmark(0.2, redemption), "high", "20% 低于 p50 → high（本次修复的核心用例）");
eq(S.severityFromBenchmark(0.46, redemption), "medium", "恰好 p50 → medium（不低于中位）");
eq(S.severityFromBenchmark(0.55, redemption), "medium", "55% 在 p50~p75 之间 → medium");
eq(S.severityFromBenchmark(0.62, redemption), "low", "恰好 p75 → low（已进前 25%）");
eq(S.severityFromBenchmark(0.7, redemption), "low", "70% 高于 p75 → low");

/* ---------- 3. 按行业基准定档（better = low） ---------- */
section("按行业基准定档 · 越低越好（获客成本）");
const cac = { p50: 32, p75: 21, better: "low" };

eq(S.severityFromBenchmark(50, cac), "high", "成本 50 高于中位 32 → high");
eq(S.severityFromBenchmark(32, cac), "medium", "恰好中位 → medium");
eq(S.severityFromBenchmark(25, cac), "medium", "25 在 21~32 之间 → medium");
eq(S.severityFromBenchmark(21, cac), "low", "恰好 p75（前 25%，21 更低更好）→ low");
eq(S.severityFromBenchmark(15, cac), "low", "成本 15 优于前 25% → low");

/* ---------- 4. 缺失值不能伪装成 0 ---------- */
section("缺失值处理");
eq(S.severityFromBenchmarkOrUnknown(null, redemption), "medium", "null → medium（不知道 ≠ 出了问题）");
eq(S.severityFromBenchmarkOrUnknown(undefined, redemption), "medium", "undefined → medium");
eq(
  S.severityFromBenchmarkOrUnknown(0, redemption),
  "high",
  "真实值 0 → high（和 null 必须区别对待，0 是坏值不是缺失）",
);

/* ---------- 5. 渠道角色划分 ---------- */
section("渠道角色划分");
eq(
  S.calcChannelRoleShares([
    { id: "creator", monthlySpend: 9000 },
    { id: "content", monthlySpend: 5000 },
    { id: "livestream", monthlySpend: 4000 },
    { id: "search", monthlySpend: 2000 },
    { id: "localpush", monthlySpend: 0 },
  ]),
  { acquisition: 0.7, conversion: 0.3, unclassified: [] },
  "当前商户：种草 70% / 承接 30%",
);

eq(
  S.calcChannelRoleShares([{ id: "unknown_channel", monthlySpend: 100 }]).unclassified,
  ["unknown_channel"],
  "未归档渠道要能被发现（否则占比算错却没人知道）",
);

eq(
  S.calcChannelRoleShares([{ id: "creator", monthlySpend: 0 }]),
  { acquisition: 0, conversion: 0, unclassified: [] },
  "总预算为 0 时返回 0，不产生 NaN",
);

eq(
  S.calcChannelRoleShares([{ id: "creator", monthlySpend: null }]),
  { acquisition: 0, conversion: 0, unclassified: [] },
  "monthlySpend 为 null 按 0 算，不崩溃",
);

/* ---------- 6. 渠道结构失衡（含浮点边界） ---------- */
section("渠道结构失衡阈值");
eq(S.severityFromChannelMix({ acquisition: 0.7, conversion: 0.3, unclassified: [] }), "high", "差值 40 个百分点 → high（浮点 0.39999999999999997 必须仍判 high）");
eq(S.severityFromChannelMix({ acquisition: 0.9, conversion: 0.1, unclassified: [] }), "high", "差值 80 → high");
eq(S.severityFromChannelMix({ acquisition: 0.6, conversion: 0.4, unclassified: [] }), "medium", "差值 20 → medium（边界）");
eq(S.severityFromChannelMix({ acquisition: 0.55, conversion: 0.45, unclassified: [] }), "low", "差值 10 → low，正常结构不报警");
eq(S.severityFromChannelMix({ acquisition: 0.5, conversion: 0.5, unclassified: [] }), "low", "完全均衡 → low");
eq(S.severityFromChannelMix({ acquisition: 0.3, conversion: 0.7, unclassified: [] }), "low", "承接端反而更多 → low，不反向报警");

/* 浮点陷阱专项：逐个百分点扫一遍，确认没有因为精度掉档 */
section("浮点精度专项（0.01 步长全扫）");
let floatBugs = 0;
for (let a = 0; a <= 100; a += 1) {
  const acquisition = a / 100;
  const conversion = (100 - a) / 100;
  const gapPercent = a - (100 - a); // 真实差值（百分点）
  const got = S.severityFromChannelMix({ acquisition, conversion, unclassified: [] });
  const want = gapPercent >= 40 ? "high" : gapPercent >= 20 ? "medium" : "low";
  if (got !== want) {
    floatBugs += 1;
    failures.push(`      种草 ${a}% / 承接 ${100 - a}% 判成 ${got}，应为 ${want}`);
  }
}
eq(floatBugs, 0, "0~100% 全部组合的定档都符合阈值，无浮点掉档");

/* ---------- 7. 其他业务阈值 ---------- */
section("其他业务阈值");
eq(S.severityFromCreatorShare(0.52), "high", "达人占比 ≥50% → high");
eq(S.severityFromCreatorShare(0.45), "medium", "达人占比 45% → medium（原实现是 high，本次有意改变）");
eq(S.severityFromCreatorShare(0.35), "medium", "恰好 35% → medium");
eq(S.severityFromCreatorShare(0.2), "low", "达人占比 20% → low");

eq(S.severityFromLivestreamFreq("none"), "high", "完全不开播 → high");
eq(S.severityFromLivestreamFreq(null), "medium", "未填写 → medium（不判 high）");
eq(S.severityFromLivestreamFreq("monthly"), "medium", "每月 1-3 场 → medium");
eq(S.severityFromLivestreamFreq("weekly"), "low", "每周开播 → low");

/* ---------- 汇总 ---------- */
console.log("\n" + "=".repeat(60));
if (fail > 0) {
  console.log(`❌ ${fail} 项失败 / 共 ${pass + fail} 项\n`);
  for (const f of failures) console.log(`   ✗ ${f}`);
  process.exit(1);
}
console.log(`✅ 全部通过：${pass} 项断言`);
