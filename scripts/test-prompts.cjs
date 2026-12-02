/**
 * 提示词版本测试（Tier 3 · 第 8 步）
 *
 * 这一步最大的风险不是"代码写错"，而是"v1 被悄悄改了"：
 * 你把 prompt 拆成版本以后，如果 v1 的正文动了，之前所有评测数字就全作废了，
 * 而且不会报错——你只会发现 v2 好像没什么提升。
 *
 * 所以这个脚本检查的第一件事就是：v1 的输出，和原来 prompt.ts 的输出**逐字相同**。
 *
 * 运行：node scripts/test-prompts.cjs
 */

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

/* ---------- 一个极小的 TS 加载器：把 .ts 现场转成 CJS 再执行 ---------- */
const cache = new Map();

function resolveSpec(spec, fromFile) {
  if (spec.startsWith("@/")) {
    /*
     * 路径别名：以前这里直接抛错，因为假设 prompt 里只会有 `import type`（转译时被擦掉）。
     * v3 起不成立了 —— v3.ts 运行时 import 了 lib/severity.ts，
     * 这样 prompt 和引擎才共用同一份口径，不会抄成两份后各自漂移。
     * 所以这里把 @/ 映射回项目根目录，和 tsconfig 的 paths 保持一致。
     */
    const base = path.join(ROOT, spec.slice(2));
    for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}.js`, base, path.join(base, "index.ts")]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    throw new Error(`路径别名解析不到文件：${spec}（来自 ${fromFile}）`);
  }
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}.js`, base]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`找不到模块：${spec}（来自 ${fromFile}）`);
}

function loadModule(file) {
  if (cache.has(file)) return cache.get(file).exports;

  /*
   * JSON 不能送进 transpileModule —— 对非 TS 文件它会抛
   * "Debug Failure. Output generation failed"，而且堆栈指不到真正出问题的文件，
   * 排查起来很费时间。lib/mock.ts 会 import 一批 .json，所以这里必须分流。
   */
  if (file.endsWith(".json")) {
    const mod = { exports: JSON.parse(fs.readFileSync(file, "utf8")) };
    cache.set(file, mod);
    return mod.exports;
  }

  const source = fs.readFileSync(file, "utf8");
  const js = ts.transpileModule(source, {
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

  const localRequire = (spec) => loadModule(resolveSpec(spec, file));
  new Function("exports", "require", "module", js)(mod.exports, localRequire, mod);
  return mod.exports;
}

/* ---------- 开始测 ---------- */
const basePrompt = loadModule(path.join(ROOT, "lib/ai/prompt.ts"));
const registry = loadModule(path.join(ROOT, "lib/ai/prompts/index.ts"));

const sources = [
  { id: "src_industry_2026h1", name: "行业基准", publisher: "平台", credibility: "高" },
  { id: "src_competitor_tracking", name: "竞品动态", publisher: "平台", credibility: "中" },
];

const sampleProfile = {
  storeName: "测试店",
  industry: "餐饮-烤肉",
  city: "深圳",
  storeCount: 1,
  avgTicket: 120,
  costPerOrder: 48,
  monthlyBudget: 20000,
  goal: { metric: "gmv_redemption", metricLabel: "核销成交额", targetLiftRate: 0.2 },
  channels: [{ id: "creator", label: "达人探店", monthlySpend: 9000, note: "合作 6 位腰部达人" }],
  soldOrders: 1000,
  redeemedOrders: 550,
  customerCount: 500,
  returningCustomers: 90,
};

const userInput = {
  profile: sampleProfile,
  industry: { sourceId: "src_industry_2026h1", period: "2026H1", benchmarks: {} },
  competitors: [],
  consumerInsights: [],
};

let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed += 1;
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? `（${detail}）` : ""}`);
}

const v1 = registry.PROMPTS.v1;
const v2 = registry.PROMPTS.v2;
const v3 = registry.PROMPTS.v3;
const severity = loadModule(path.join(ROOT, "lib/severity.ts"));

check("注册表里有 v1 / v2 / v3", Boolean(v1 && v2 && v3));
check("默认版本是 v3", registry.DEFAULT_PROMPT_VERSION === "v3");

/* 1) 最重要的一条：v1 的输出必须和拆分前逐字相同 */
const oldSystem = basePrompt.buildSystemPrompt(sources);
const newSystem = v1.buildSystemPrompt(sources);
check(
  "v1 系统指令与拆分前逐字相同",
  oldSystem === newSystem,
  oldSystem === newSystem ? `${oldSystem.length} 字` : `长度 ${oldSystem.length} → ${newSystem.length}`,
);
check("v1 用户指令与拆分前逐字相同", basePrompt.buildUserPrompt(userInput) === v1.buildUserPrompt(userInput));

/* 2) v2 必须是"v1 + 追加"，不能是另一份重写 */
const v2System = v2.buildSystemPrompt(sources);
check("v2 = v1 + 追加内容", v2System.startsWith(oldSystem), `多出 ${v2System.length - oldSystem.length} 字`);
check("v2 里有追加约束小节", v2System.includes("## 追加约束"));
check("v2 的 3 条约束都在", ["引用可以，复述不行", "时间窗和数字", "dataGaps 必须指向字段"].every((k) => v2System.includes(k)));
check("v2 的用户指令与 v1 相同（本次只改系统指令）", v2.buildUserPrompt(userInput) === v1.buildUserPrompt(userInput));

/* 3) v3 必须是"v2 + 追加"，并且追加段落来自 lib/severity.ts 而不是另抄一份 */
const v3System = v3.buildSystemPrompt(sources);
check("v3 = v2 + 追加内容", v3System.startsWith(v2System), `多出 ${v3System.length - v2System.length} 字`);
check("v3 里有严重度定档小节", v3System.includes("## 严重度怎么定档"));
check(
  "v3 的追加段落逐字等于 buildSeverityPromptBlock()（没有抄第二份口径）",
  v3.V3_APPENDIX.includes(severity.buildSeverityPromptBlock()),
);
check(
  "v3 引用了现行阈值文字 SEVERITY_RULE_TEXT",
  v3System.includes(severity.SEVERITY_RULE_TEXT),
);
check("v3 要求 severity 能从 evidence 推出来", v3System.includes("必须能从它自己的 evidence 里的数字推出来"));
check("v3 的用户指令与 v2 相同（本次只改系统指令）", v3.buildUserPrompt(userInput) === v2.buildUserPrompt(userInput));

/* 4) Agent 版提示词也要有同一套口径，否则两条路径又分叉 */
const agentPrompt = loadModule(path.join(ROOT, "lib/agent/prompt.ts"));
const agentSystem = agentPrompt.buildAgentSystemPrompt();
check("Agent 系统指令里有严重度定档小节", agentSystem.includes("## 严重度怎么定档"));
check(
  "Agent 版和 v3 用的是同一段口径",
  agentSystem.includes(severity.buildSeverityPromptBlock()),
);

/* 5) 版本号选错时要退回默认版，而不是崩掉 */
check("传不存在的版本会退回默认版", registry.getPrompt("v9").version === registry.DEFAULT_PROMPT_VERSION);
check("传 v2 能取到 v2", registry.getPrompt("v2").version === "v2");
check("传 v3 能取到 v3", registry.getPrompt("v3").version === "v3");
check("不传版本时用默认版", registry.getPrompt().version === registry.DEFAULT_PROMPT_VERSION);
check("v1 仍然可以被显式指定（回滚路径没断）", registry.getPrompt("v1").version === "v1");

/* 6) 顺手把各版 prompt 的字数打出来：A/B 报告里要用 */
console.log(
  `\n系统指令字数：v1 ${oldSystem.length} → v2 ${v2System.length}（+${v2System.length - oldSystem.length}）→ v3 ${v3System.length}（+${v3System.length - v2System.length}）`,
);
console.log(`用户指令字数：${v1.buildUserPrompt(userInput).length} 字（三版相同）`);
console.log(`Agent 系统指令字数：${agentSystem.length} 字`);

if (failed > 0) {
  console.log(`\n${failed} 项没通过。先别往下走，把上面 ✗ 那行发我。`);
  process.exit(1);
}
console.log("\n全部通过：v1 没被动过，v2 在 v1 上加料，v3 在 v2 上加严重度口径。");
