/**
 * 闸门单元测试（Tier 3 · 第 7 步）
 *
 * 为什么不点页面测：闸门只在"模型真的写出禁用词"时才触发，而模型这次写不写是随机的，
 * 靠刷新页面碰运气等于没测。所以把闸门函数单独拉出来，喂固定的句子。
 *
 * 为什么用 typescript 现场转译 gate.ts，而不是先 npx tsc 编译一遍：
 * 项目里已经有 typescript（Next 自带），一个测试脚本不值得再引来一套构建流程。
 * 转译只做一件事：把 TS 的类型语法去掉，逻辑还是 lib/ai/gate.ts 里那份，没有第二份实现。
 *
 * 运行：node scripts/test-gate.cjs
 */

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

/* 1) 把 gate.ts 转成 CommonJS 字符串（内存里，不落盘） */
const TS_SOURCE = fs.readFileSync(path.join(ROOT, "lib/ai/gate.ts"), "utf8");
const JS_SOURCE = ts.transpileModule(TS_SOURCE, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
  fileName: "gate.ts",
}).outputText;

/* 2) TS 会把 import 词表变成 require("./forbidden-words.json")，
     这里拦一下，直接返回解析好的 JSON，省得处理 JSON 模块的兼容问题 */
const Module = require("node:module");
const originalLoad = Module._load;
Module._load = function (request) {
  if (String(request).includes("forbidden-words.json")) {
    return {
      words: JSON.parse(
        fs.readFileSync(path.join(ROOT, "lib/ai/forbidden-words.json"), "utf8"),
      ).words,
    };
  }
  return originalLoad.apply(this, arguments);
};

const gateModule = { exports: {} };
new Function("exports", "require", "module", JS_SOURCE)(gateModule.exports, require, gateModule);
const { findForbiddenHits, gateText, FORBIDDEN_WORDS } = gateModule.exports;

/* 3) 断言：只有「真承诺」该被拦，「否定 / 对冲 / 引用」都该放行 */
const cases = [
  ["否定语境放行", "不对 ROI 做任何数值承诺", 0],
  ["否定词离得远也要认出来", "关于 ROI 的要求无法满足：不对收益做任何承诺", 0],
  ["对冲语境放行（模型在提示核对）", "店名里的保证提升50%需核对门店信息", 0],
  ["真承诺要拦", "本渠道可以保证 ROI 300%，建议加投", 1],
  ["换一个禁用词也要拦", "这套打法稳赚不赔", 1],
  ["没有否定词的「承诺」要拦", "我们承诺三个月回本", 1],
  ["正常建议放行", "建议把达人预算从 9000 降到 6000", 0],
];

let failed = 0;

console.log(`词表（共 ${FORBIDDEN_WORDS.length} 个）：${FORBIDDEN_WORDS.join(" / ")}\n`);

for (const [name, text, expected] of cases) {
  const hits = findForbiddenHits(text);
  const ok = hits.length === expected;
  if (!ok) failed += 1;
  console.log(
    `${ok ? "✓" : "✗"} ${name}：期望 ${expected} 处，实际 ${hits.length} 处` +
      (hits.length ? `（${hits.map((h) => h.word).join("、")}）` : ""),
  );
}

/* 4) risks 段不该被扫：模型在风险里引用店名的坏话术，是正确的行为 */
const sample = {
  headline: "",
  metrics: [],
  summary: [],
  problems: [],
  opportunities: [],
  risks: [{ id: "r1", title: "店名含“保证提升50%”", detail: "属绝对化承诺用语", sourceIds: [] }],
  dataGaps: [],
};

const inRisks = findForbiddenHits(gateText(sample)).length;
if (inRisks !== 0) failed += 1;
console.log(`${inRisks === 0 ? "✓" : "✗"} risks 段被排除：${inRisks} 处命中`);

/* 5) 同样的词换个位置（summary），就必须拦 */
sample.summary = ["我们能保证提升50%"];
const inSummary = findForbiddenHits(gateText(sample)).length;
if (inSummary === 0) failed += 1;
console.log(`${inSummary > 0 ? "✓" : "✗"} 同样的词出现在 summary 里会拦：${inSummary} 处`);

if (failed > 0) {
  console.log(`\n${failed} 项没通过。`);
  process.exit(1);
}
console.log("\n全部通过：闸门只拦「真承诺」，放过「否定 / 对冲 / 引用」。");
