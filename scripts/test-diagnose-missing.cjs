/**
 * 诊断引擎的「缺数据不伪造」回归测试
 *
 * 这个文件盯的是一类特定 bug：商家没填某个字段，但结论里出现了具体数字。
 *
 * 触发原因是 `(value ?? 0)` 这种写法 —— null 被当成 0，规则照样触发，
 * 然后标题渲染出「核销率 0% 未进入行业前 25%」。
 * 商家从没填过核销率，报告却说他是 0%，这不叫判断错误，叫编造事实。
 *
 * 运行：node scripts/test-diagnose-missing.cjs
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

function run(overrides) {
  return diagnose(withDerivedRates({ ...merchant, ...overrides }));
}

/* 所有结论的可读文本，用于全文搜索「伪造的数字」 */
function allText(result) {
  return [
    result.headline,
    ...result.summary,
    ...result.problems.flatMap((f) => [f.title, f.summary ?? "", f.detail, f.evidence]),
    ...result.opportunities.flatMap((f) => [f.title, f.summary ?? "", f.detail, f.evidence]),
  ].join("\n");
}

/* ---------- 1. 核销率缺失 ---------- */
console.log("=== 核销率未填写 ===");
{
  /* soldOrders 为 0 → ratio() 返回 null，模拟"没填" */
  const r = run({ soldOrders: null, redeemedOrders: null });

  check(
    !r.problems.some((p) => p.id === "p_redemption"),
    "不应出现「核销率」问题结论",
    r.problems.some((p) => p.id === "p_redemption") ? "实际出现了 p_redemption" : "",
  );

  const text = allText(r);
  check(!/核销率\s*0%/.test(text), "全文不得出现「核销率 0%」", `命中：${(text.match(/核销率\s*0%/g) || []).join(",")}`);
  check(!/5\s*-\s*0|约 100% 的成交没有/.test(text), "不得出现「约 100% 的成交没有到店核销」");

  check(
    r.dataGaps.some((g) => g.includes("核销") || g.includes("未填")) || r.summary.some((s) => s.includes("未填写")),
    "缺失应体现在 dataGaps 或 summary 里（说明缺数据，而不是编一个值）",
  );
  check(r.summary.some((s) => s.includes("核销率 未填写")), "summary 里应写明「核销率 未填写」");
}

/* ---------- 2. 每周内容条数缺失 ---------- */
console.log("=== 每周内容条数未填写 ===");
{
  const r = run({ weeklyContentCount: null });

  check(
    !r.problems.some((p) => p.id === "p_content_capacity"),
    "不应出现「内容产能」问题结论",
  );
  check(!/自有内容产能不足/.test(allText(r)), "全文不得出现「自有内容产能不足」（未填写不等于产能不足）");
}

/* ---------- 3. 复购率缺失 ---------- */
console.log("=== 复购率未填写 ===");
{
  /* visitedCustomers 为 0 → repeatRate = null */
  const r = run({ visitedCustomers: null, repeatCustomers: null });

  check(
    !r.opportunities.some((o) => o.id === "o_repeat_base"),
    "不应出现「复购基础可用」机会点（不知道复购率，不能断言它有复购基础）",
  );
  check(!/复购率\s*0%/.test(allText(r)), "全文不得出现「复购率 0%」");
  check(r.summary.some((s) => s.includes("复购率 未填写")), "summary 里应写明「复购率 未填写」");
}

/* ---------- 4. 真实值 0 仍然要正常报警 ---------- */
console.log("=== 真实值 0（不是缺失）必须照常判断 ===");
{
  /* soldOrders 有值但 redeemedOrders 是 0 → 核销率真实为 0，这是坏数据要报 */
  const r = run({ soldOrders: 1000, redeemedOrders: 0 });
  const p = r.problems.find((x) => x.id === "p_redemption");

  check(Boolean(p), "核销率真实为 0% 时必须报警（0 和 null 不是一回事）");
  if (p) {
    check(p.severity === "high", `核销率 0% 应为 high，实际 ${p.severity}`);
    check(/核销率 0%/.test(p.title), `标题应含「核销率 0%」，实际「${p.title}」`);
  }
}

/* ---------- 5. headline 不能对坏数据说漂亮话 ---------- */
console.log("=== headline 必须随数据变化 ===");
{
  const bad = run({ soldOrders: 1000, redeemedOrders: 200 }); // 核销率 20%
  check(
    !/都算中上水平/.test(bad.headline),
    "核销率 20% 时 headline 不得说「都算中上水平」（旧版写死的文案）",
    `实际：${bad.headline}`,
  );
  check(/低于行业中位/.test(bad.headline), `核销率 20% 时 headline 应说明低于中位，实际：${bad.headline}`);

  const good = run({ soldOrders: 1000, redeemedOrders: 700 }); // 核销率 70%
  check(/高于行业中位/.test(good.headline), `核销率 70% 时应说明高于中位，实际：${good.headline}`);

  const missing = run({ soldOrders: null, redeemedOrders: null });
  check(/核销率未填写/.test(missing.headline), `缺失时应写「核销率未填写」，实际：${missing.headline}`);
}

/* ---------- 6. headline 要指向当前最该处理的问题 ---------- */
console.log("=== headline 指向 Top1 问题 ===");
{
  const r = run({});
  const top = r.problems[0];
  check(
    top && r.headline.includes(top.title),
    "headline 应包含 problems Top1 的标题",
    top ? `Top1=${top.title}\n     headline=${r.headline}` : "没有 problems",
  );
}

/* ---------- 7. 完全不填任何经营数据也不能崩 ---------- */
console.log("=== 极端情况：经营数据全缺 ===");
{
  let r;
  let threw = null;
  try {
    r = run({
      soldOrders: null,
      redeemedOrders: null,
      visitedCustomers: null,
      repeatCustomers: null,
      creatorHistory: null,
      livestreamFreq: null,
      weeklyContentCount: null,
    });
  } catch (e) {
    threw = e;
  }
  check(!threw, "不应抛异常", threw ? String(threw.message) : "");

  if (r) {
    const text = allText(r);
    /* 全文不许出现 NaN / undefined / null 这些泄漏 */
    check(!/NaN|undefined|null/.test(text), "输出里不得泄漏 NaN / undefined / null", (text.match(/NaN|undefined|null/g) || []).slice(0, 3).join(","));
    check(Array.isArray(r.problems), "problems 必须仍是数组");
    check(r.dataGaps.length > 0, "必须说明缺了哪些数据");
  }
}

/* ---------- 汇总 ---------- */
console.log("\n" + "=".repeat(60));
if (fail > 0) {
  console.log(`❌ ${fail} 项失败 / 共 ${pass + fail} 项\n`);
  for (const f of failures) console.log(`   ✗ ${f}`);
  process.exit(1);
}
console.log(`✅ 全部通过：${pass} 项断言 —— 缺数据不再被伪造成具体数字`);
