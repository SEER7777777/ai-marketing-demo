const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(ROOT, "lib/ai/cost.ts"), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  fileName: "cost.ts",
}).outputText;

const mod = { exports: {} };
new Function("exports", "require", "module", js)(mod.exports, require, mod);
const { normalizeUsage, estimateCost, addToSummary, EMPTY_SUMMARY, formatCny, PRICE_TABLE } = mod.exports;

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? `（${detail}）` : ""}`);
};

/* 1) 两种 usage 形状都要认得 */
const rawFromApi = { prompt_tokens: 3000, completion_tokens: 800, prompt_cache_hit_tokens: 2000 };
const u1 = normalizeUsage(rawFromApi);
check("认得模型原始 usage", u1 && u1.promptTokens === 3000 && u1.cacheHitTokens === 2000);

const rawFromAgent = { promptTokens: 5000, completionTokens: 900, cacheHitTokens: 4000 };
const u2 = normalizeUsage(rawFromAgent);
check("认得 AgentUsage", u2 && u2.promptTokens === 5000 && u2.cacheHitTokens === 4000);

check("垃圾输入返回 null", normalizeUsage(null) === null && normalizeUsage({}) === null);
check("缓存数不会超过输入数", normalizeUsage({ prompt_tokens: 100, prompt_cache_hit_tokens: 999 }).cacheHitTokens === 100);

/* 2) 没配价格必须返回 null，不能返回 0 */
check("没配价格的模型返回 null", estimateCost("某个没配的模型", u1) === null);

/* 3) 手动塞一个价格，验证算得对 */
PRICE_TABLE["测试模型"] = { currency: "CNY", inputMissPerM: 2, inputHitPerM: 0.5, outputPerM: 8 };
const est = estimateCost("测试模型", u1);            // 输入 3000，其中 2000 命中；输出 800
const expected = (1000 / 1e6) * 2 + (2000 / 1e6) * 0.5 + (800 / 1e6) * 8;
check("价格算得对", est && Math.abs(est.costCny - expected) < 1e-12, `¥${est?.costCny}`);

/* 4) 累加：算不出来的那一次单独计数 */
let s = addToSummary(EMPTY_SUMMARY, u1, est);
s = addToSummary(s, u1, null);
check("累加 2 次、其中 1 次没价格", s.calls === 2 && s.unpricedCalls === 1);

/* 5) 金额格式化 */
check("小金额不显示成 0", formatCny(0.0000123) === "¥0.000012", formatCny(0.0000123));

console.log(`\n已配价格的模型：${Object.keys(PRICE_TABLE).length} 个`);
if (failed > 0) { console.log(`\n${failed} 项没通过。`); process.exit(1); }
console.log("\n全部通过。");