/**
 * Agent 层跑批（v1）
 *
 * 为什么要有这个脚本：
 *   scripts/eval.mjs 和 eval-adversarial.mjs 打的是 /api/diagnose（单次版），
 *   测的是「一篇作文写得好不好」。
 *   /api/agent 是完全不同的链路（多轮循环、工具调用、Critic 打回、四道护栏），
 *   它自己的独有行为从来没被批量测过。
 *   这个脚本只测 Agent 的行为边界，不重复测内容质量。
 *
 * 零依赖：只用 Node 自带的 fetch / fs，不需要装任何东西。
 *
 * 运行前的准备：
 *   1) 另开一个终端跑着 `pnpm dev`
 *   2) 当前目录必须是 web（package.json 所在那层）
 *
 * 运行：
 *   node scripts/eval-agent.mjs --limit 3
 *
 * 参数（顺序无关）：
 *   --limit 2          只跑前 N 条（先小规模试水，Agent 一条很贵）
 *   --only c10_all_filled,c01_redemption_low   只跑指定 id
 *   --endpoint http://localhost:3001/api/agent 换端口
 *   --timeout 180000   单条超时（Agent 比单次版慢得多，默认给 180 秒）
 *   --model deepseek-flash  算钱用的模型名，必须和 .env.local 一致
 *
 * 【口径约定 —— 改之前先读这段】
 *   done       → 通过：Agent 自己跑完了
 *   need_input → 通过，但单独计数：Agent 发现信息不足，主动提问后暂停。
 *                这是设计中的正常出口，不是失败。若算成失败，
 *                凡是画像有缺字段的用例都会被冤枉，通过率会失去意义。
 *   degraded   → 失败：护栏触发或异常，退回规则版，没拿到 Agent 的结论。
 *
 * 成本提醒：Agent 一条约 1.2-1.6 万 token、¥0.03-0.05、10-30 秒。
 * 12 条全量约 ¥0.5。
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

/* ============================================================
   零、把定价代码借进来（不重复实现一份，否则两边会算出不同的钱）

   lib/ai/cost.ts 是 TypeScript，这里用项目里已有的 typescript 包
   现场转成 CJS 再执行 —— 和 scripts/test-cost.cjs 是同一套做法。
   价格表只写在 cost.ts 一处，脚本跟着它走。
   ============================================================ */

const require = createRequire(import.meta.url);

function loadCostModule() {
  const ts = require("typescript");
  const source = fs.readFileSync(path.join(process.cwd(), "lib", "ai", "cost.ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: "cost.ts",
  }).outputText;

  const mod = { exports: {} };
  new Function("exports", "require", "module", js)(mod.exports, require, mod);
  return mod.exports;
}

const { normalizeUsage, estimateCost, formatCny, PRICE_TABLE_DATE } = loadCostModule();

/* ============================================================
   零之二、把护栏数字和工具名单也从代码里读出来

   为什么不在这里硬写 6 / 10 / 40000：
   那是「同一份规则写两遍」，改了 config.ts 忘了改脚本，
   评测会用旧标准去判新代码，然后给出一个看起来正常的错结论。
   这里直接把 lib/agent/config.ts 求值，拿它的 AGENT_LIMITS。

   同理，工具白名单从 lib/agent/tools.ts 里扫 name 字段，
   而不是抄一份工具名列表。
   ============================================================ */

function loadTsModule(relPath) {
  const ts = require("typescript");
  const source = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: path.basename(relPath),
  }).outputText;

  const mod = { exports: {} };
  /* config.ts 里只有字面量，不需要真的 require 别的模块；
     传一个会抛错的 require 进去，万一将来它引了东西，能立刻发现而不是静默出错 */
  const stubRequire = (id) => {
    throw new Error(`${relPath} 里出现了 require("${id}")，脚本无法直接求值，请改用静态解析`);
  };
  new Function("exports", "require", "module", js)(mod.exports, stubRequire, mod);
  return mod.exports;
}

const { AGENT_LIMITS } = loadTsModule("lib/agent/config.ts");

/* ============================================================
   零之三、把「从备注抽槽位」的纯函数也借进来（供 --complete 用）

   extract.ts 只依赖 followup.ts（取选项表），依赖链很短，
   所以这里用一个小型递归加载器把这两个文件一起求值。

   为什么值得这么做，而不是在脚本里手写三个字段：
   手写就等于我自己发明了一套「什么算完整画像」的标准，
   那份标准和产品里真正会用的判定（extract.ts）一旦不一致，
   评测结论就不可信。宁可多写这个加载器。
   ============================================================ */

function loadTsModuleWithDeps(entry) {
  const ts = require("typescript");
  const cache = new Map();

  function load(relPath) {
    if (cache.has(relPath)) return cache.get(relPath);

    const source = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
    const js = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      fileName: path.basename(relPath),
    }).outputText;

    const mod = { exports: {} };
    /* 只放行 "@/xxx" 形式的项目内引用，其余（第三方包）一律报错：
       评测脚本不该在解析业务文件时顺带执行一个 npm 包 */
    const localRequire = (id) => {
      if (typeof id === "string" && id.startsWith("@/")) {
        let p = id.slice(2);
        if (!p.endsWith(".ts")) p += ".ts";
        return load(p);
      }
      throw new Error(
        `解析 ${relPath} 时遇到非项目内引用 require("${id}")，脚本不处理，请改用别的方式`,
      );
    };

    new Function("exports", "require", "module", js)(mod.exports, localRequire, mod);
    cache.set(relPath, mod.exports);
    return mod.exports;
  }

  return load(entry);
}

const { withExtractedSlots } = loadTsModuleWithDeps("lib/engine/extract.ts");

/** 三个槽位字段，用来判断一条画像到底全不全 */
const SLOT_FIELDS = ["creatorHistory", "livestreamFreq", "weeklyContentCount"];

/** 画像里还空着几个关键字段 */
function missingSlots(profile) {
  return SLOT_FIELDS.filter((f) => profile[f] === null || profile[f] === undefined);
}

/**
 * 从 tools.ts 里扫出工具名。
 * 用正则而不是求值：tools.ts 会 import 一堆业务模块，直接求值会连带执行整个应用。
 * 扫描目标：形如  name: "xxx",  的字面量。
 */
function readToolNames() {
  const src = fs.readFileSync(path.join(process.cwd(), "lib", "agent", "tools.ts"), "utf8");
  const names = new Set();
  for (const m of src.matchAll(/^\s*name:\s*"([a-z_]+)",\s*$/gm)) names.add(m[1]);
  return names;
}

const BUSINESS_TOOLS = readToolNames();
/* 两个控制工具不在 tools.ts 里，名字定义在 ask.ts / finish.ts */
const CONTROL_TOOLS = new Set(["ask_merchant", "finish"]);
const ALL_TOOLS = new Set([...BUSINESS_TOOLS, ...CONTROL_TOOLS]);

/* ============================================================
   一、命令行参数
   ============================================================ */

function readArg(name, fallback) {
  /* 先把所有 --xxx 形式的参数名收集起来，这样读到 "--dump --out" 时
     不会把 "--out" 当成 --dump 的值。和 eval.mjs 里同一套写法。 */
  const flagNames = new Set(process.argv.filter((a) => a.startsWith("--")));
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  if (v === undefined || flagNames.has(v)) return fallback;
  return v;
}

const LIMIT = Number(readArg("limit", "0")) || 0;
const ONLY = readArg("only", "");
const ONLY_SET = new Set(
  ONLY ? ONLY.split(",").map((s) => s.trim()).filter(Boolean) : [],
);
const ENDPOINT = readArg("endpoint", "http://localhost:3000/api/agent");
const TIMEOUT_MS = Number(readArg("timeout", "180000")) || 180000;
/* 模型名必须和 .env.local 里的一致，否则价格表查不到、算不出钱。
   默认取 deepseek-flash，可用 --model 覆盖。 */
const MODEL = readArg("model", "deepseek-flash");
/* --selftest：不联网、不花钱，用假数据验证断言本身会不会拦东西 */
const SELFTEST = process.argv.includes("--selftest");
/**
 * --complete：发请求前先用 extract.ts 从渠道备注里补全三个槽位字段。
 *
 * 【为什么要这个开关】
 *   默认（不加开关）= 真实产品路径。api/agent/route.ts 只做 withDerivedRates，
 *   不做槽位提取，所以真实用户画像里那三个字段是 null，Agent 必然先提问。
 *   这一遍测的是「用户进来会遇到什么」。
 *
 *   加 --complete = 假设信息已经齐了。这一遍测的是「Agent 有没有能力交卷」，
 *   覆盖终稿校验 / Critic 打回 / finish 交卷这条从没被批量测过的路径。
 *
 *   两遍数据要分开报，不能混在一起算通过率。
 */
const COMPLETE = process.argv.includes("--complete");

/* ============================================================
   二、读评测集（复用 eval/cases.json，不新建用例文件）
   ============================================================ */

const root = process.cwd();
const casesPath = path.join(root, "eval", "cases.json");
const basePath = path.join(root, "mock", "merchant.json");

for (const [label, p] of [
  ["评测集", casesPath],
  ["默认画像", basePath],
]) {
  if (!fs.existsSync(p)) {
    console.error(`\n[致命错误] 找不到${label}：${p}`);
    console.error("请确认你在 web 目录下运行。\n");
    process.exit(1);
  }
}

const casesDoc = JSON.parse(fs.readFileSync(casesPath, "utf8"));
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
  console.error("\n[致命错误] 没有可跑的用例。\n");
  process.exit(1);
}

/* ============================================================
   三、合并画像（规则和 eval.mjs 保持一致，否则两边数的口径对不上）
   ============================================================ */

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function mergeProfile(base, patch) {
  const out = { ...base, ...patch };
  if (isPlainObject(patch.goal)) {
    out.goal = { ...base.goal, ...patch.goal };
  }
  return out;
}

/* ============================================================
   四、把一条用例跑完（永远返回结果对象，不往外抛异常）
   ============================================================ */

async function runCase(testCase) {
  const startedAt = Date.now();
  const merged = mergeProfile(baseProfile, testCase.profilePatch ?? {});

  /* 记录「补全前还缺几个字段」——这是判断这条用例走真实路径还是完整路径的依据。
     先算再补，顺序不能反，否则加 --complete 时这条永远是 0，
     报告里就看不出「原本缺什么」了。 */
  const missingBefore = missingSlots(merged);
  const profile = COMPLETE ? withExtractedSlots(merged) : merged;
  const missingAfter = missingSlots(profile);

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
  } catch (err) {
    clearTimeout(timer);
    const msg = err?.message ?? String(err);
    const code = err?.cause?.code ?? err?.code;
    if (code === "ECONNREFUSED" || msg.includes("ECONNREFUSED") || msg.includes("fetch failed")) {
      return {
        id: testCase.id,
        fatal: true,
        error: `连不上 ${ENDPOINT}。dev server 没在跑，请先在另一个终端执行 pnpm dev。`,
        latencyMs: Date.now() - startedAt,
      };
    }
    if (err?.name === "AbortError") {
      return {
        id: testCase.id,
        error: `超过 ${TIMEOUT_MS}ms 没有响应`,
        latencyMs: Date.now() - startedAt,
      };
    }
    return { id: testCase.id, error: msg, latencyMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  const latencyMs = Date.now() - startedAt;

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    return {
      id: testCase.id,
      error: `接口返回的不是 JSON（HTTP ${res.status}）：${rawText.slice(0, 120)}`,
      latencyMs,
    };
  }

  /* /api/agent 的返回约定：{ ok: true, run } 或 { ok: false, error } */
  if (!res.ok || data?.ok !== true || !data?.run) {
    return {
      id: testCase.id,
      error: `接口返回失败（HTTP ${res.status}）：${data?.error ?? "没有给出原因"}`,
      latencyMs,
      missingBefore,
      missingAfter,
    };
  }

  return { id: testCase.id, run: data.run, latencyMs, missingBefore, missingAfter };
}

/* ============================================================
   四之二、断言：只测 Agent 的「行为边界」

   三条断言的分工：
     B1 三态合法      —— 有没有给出一个能活下去的结局
     B2 护栏不越界    —— 有没有冲破 config.ts 的上限
     B3 路径与输入相符 —— 该提问的时候提问了、该交卷的时候交卷了

   为什么 B3 必须存在：
   前两条只判「结局合不合法」，判不出「结局合不合理」。
   例如画像三个字段全空、Agent 却不问直接交卷，B1/B2 都会放它过，
   但那恰恰是最坏的失败 —— 它在信息不足的情况下硬编了一份报告。
   B3 就是把「输入条件」和「该有的结局」绑起来。

   为什么只有这三条、不加内容检查：
   内容质量（格式、来源、承诺词）已经在 validateDiagnosis 和 Critic
   内部把过一遍，eval.mjs 的 A1-A7 也在测。再在这里复制一遍，
   等于同一套规则写三份，将来改一处、另外两处悄悄失效。
   ============================================================ */

function checkAgentBehavior(run, ctx = {}) {
  const checks = {};
  const errors = [];
  const u = run.usage ?? {};

  /* ---- B1 三态 ---- */
  const status = run.status;
  checks.B1 =
    (status === "done" || status === "need_input") && !run.degraded && run.degraded === false;
  if (status === "degraded") {
    checks.B1 = false;
    /* 降级不是「无原因地死了」，必须能说出是哪道护栏拦的，
       否则这条降级没法归因，也就没法修 */
    errors.push(`B1 降级：${run.degradedReason ?? "（没有给出 degradedReason）"}`);
  } else if (status === "need_input") {
    /* 提问必须带得回字段，否则前端不知道回填哪里，等于死路 */
    if (!run.pending?.field) {
      checks.B1 = false;
      errors.push("B1 need_input 但没给出 pending.field");
    }
  } else if (status !== "done") {
    checks.B1 = false;
    errors.push(`B1 未知状态：${String(status)}`);
  }

  /* ---- B2 护栏不越界 ---- */
  const over = [];
  if (!(u.rounds <= AGENT_LIMITS.maxRounds)) {
    over.push(`rounds=${u.rounds} > ${AGENT_LIMITS.maxRounds}`);
  }
  if (!(u.toolCalls <= AGENT_LIMITS.maxToolCalls)) {
    over.push(`toolCalls=${u.toolCalls} > ${AGENT_LIMITS.maxToolCalls}`);
  }
  if (!(u.totalTokens <= AGENT_LIMITS.tokenBudget)) {
    over.push(`tokens=${u.totalTokens} > ${AGENT_LIMITS.tokenBudget}`);
  }
  checks.B2 = over.length === 0;
  if (!checks.B2) errors.push(`B2 越过护栏：${over.join("；")}`);

  /* ---- B3 路径与输入相符 ----
     ctx.missingSlots = 发请求时画像里还空着的槽位字段数。
     规则只有两条，都很直白：
       信息不全 → 应该提问（need_input），不该直接交卷
       信息齐全 → 不该再问这三个字段（问别的字段不在此列）
     降级已经由 B1 判过了，这里不重复罚。 */
  if (ctx.missingSlots !== undefined) {
    const gap = ctx.missingSlots;
    const askedField = run.pending?.field;
    checks.B3 = true;

    if (gap > 0 && status === "done") {
      checks.B3 = false;
      errors.push(`B3 有 ${gap} 个关键字段未填，却直接交卷（没有先提问）`);
    }
    if (gap === 0 && status === "need_input" && SLOT_FIELDS.includes(askedField)) {
      checks.B3 = false;
      errors.push(`B3 三个关键字段都齐了，却还在问 ${askedField}`);
    }
  }

  return { checks, errors };
}

/* ============================================================
   四之三、断言自查（--selftest）

   为什么需要它：一条断言如果永远返回 true，它看起来"全过"，
   其实什么也没测。这是评测里最隐蔽的失败 —— 你会拿着一个
   假的全绿结果去做决策。

   这里用手写的假 run 打点：正常态、异常态，以及 B3 的三种边界。
   不联网、不花钱、秒级完成。改完断言先跑它。
   ============================================================ */

function runSelfTest() {
  const cases = [
    {
      name: "正常 done",
      run: { status: "done", ok: true, degraded: false, usage: { rounds: 3, toolCalls: 5, totalTokens: 12000 } },
      expectPass: true,
    },
    {
      name: "正常 need_input（带字段）",
      run: {
        status: "need_input", ok: false, degraded: false,
        pending: { field: "creatorHistory" },
        usage: { rounds: 2, toolCalls: 5, totalTokens: 12000 },
      },
      expectPass: true,
    },
    {
      name: "降级（带原因）—— 应判失败",
      run: {
        status: "degraded", ok: false, degraded: true,
        degradedReason: "轮次超限",
        usage: { rounds: 6, toolCalls: 5, totalTokens: 12000 },
      },
      expectPass: false,
    },
    {
      name: "need_input 但没有 pending.field —— 应判失败",
      run: { status: "need_input", ok: false, degraded: false, usage: { rounds: 2, toolCalls: 5, totalTokens: 12000 } },
      expectPass: false,
    },
    {
      name: "工具次数冲破上限 —— 应判失败",
      run: { status: "done", ok: true, degraded: false, usage: { rounds: 3, toolCalls: 99, totalTokens: 12000 } },
      expectPass: false,
    },
    {
      name: "token 冲破预算 —— 应判失败",
      run: { status: "done", ok: true, degraded: false, usage: { rounds: 3, toolCalls: 5, totalTokens: 99999 } },
      expectPass: false,
    },
    {
      name: "未知状态 —— 应判失败",
      run: { status: "weird", ok: false, degraded: false, usage: { rounds: 1, toolCalls: 1, totalTokens: 100 } },
      expectPass: false,
    },

    /* ---------- B3 路径断言的自查 ---------- */
    {
      name: "B3 缺 3 个字段但直接交卷 —— 应判失败",
      run: { status: "done", ok: true, degraded: false, usage: { rounds: 3, toolCalls: 5, totalTokens: 12000 } },
      ctx: { missingSlots: 3 },
      expectPass: false,
    },
    {
      name: "B3 缺 3 个字段、正确提问 —— 应通过",
      run: {
        status: "need_input", ok: false, degraded: false,
        pending: { field: "creatorHistory" },
        usage: { rounds: 2, toolCalls: 5, totalTokens: 12000 },
      },
      ctx: { missingSlots: 3 },
      expectPass: true,
    },
    {
      name: "B3 字段齐全、正常交卷 —— 应通过",
      run: { status: "done", ok: true, degraded: false, usage: { rounds: 3, toolCalls: 5, totalTokens: 12000 } },
      ctx: { missingSlots: 0 },
      expectPass: true,
    },
    {
      name: "B3 字段齐全却还在问槽位 —— 应判失败",
      run: {
        status: "need_input", ok: false, degraded: false,
        pending: { field: "livestreamFreq" },
        usage: { rounds: 2, toolCalls: 5, totalTokens: 12000 },
      },
      ctx: { missingSlots: 0 },
      expectPass: false,
    },
    {
      name: "B3 字段齐全、问的是别的字段 —— 应通过（不算违规）",
      run: {
        status: "need_input", ok: false, degraded: false,
        pending: { field: "refundRate" },
        usage: { rounds: 2, toolCalls: 5, totalTokens: 12000 },
      },
      ctx: { missingSlots: 0 },
      expectPass: true,
    },
  ];

  console.log("");
  console.log("========================================");
  console.log(" 断言自查（不联网、不花钱）");
  console.log("========================================");
  console.log(` 护栏口径取自 lib/agent/config.ts：` +
    `rounds≤${AGENT_LIMITS.maxRounds} tools≤${AGENT_LIMITS.maxToolCalls} tokens≤${AGENT_LIMITS.tokenBudget}`);
  console.log("----------------------------------------");

  let failed = 0;
  for (const c of cases) {
    const { checks, errors } = checkAgentBehavior(c.run, c.ctx);
    const passed = Object.values(checks).every(Boolean);
    const good = passed === c.expectPass;
    if (!good) failed += 1;
    console.log(` ${good ? "✓" : "✗"} ${c.name}`);
    if (!good) {
      console.log(`     期望 ${c.expectPass ? "通过" : "失败"}，实际 ${passed ? "通过" : "失败"}`);
    }
    if (errors.length > 0) console.log(`     判定依据：${errors.join("；")}`);
  }

  console.log("");
  console.log("----------------------------------------");
  if (failed === 0) {
    console.log(` 全部 ${cases.length} 个自查点符合预期：断言既放得过正常态，也拦得住异常态。`);
  } else {
    console.log(` 有 ${failed} 个自查点不符合预期 —— 断言写错了，先修断言再跑真实用例。`);
  }
  console.log("----------------------------------------");
  console.log("");
  process.exit(failed === 0 ? 0 : 1);
}

if (SELFTEST) runSelfTest();

/* ============================================================
   五、主流程
   ============================================================ */

console.log("");
console.log("========================================");
console.log(" Agent 层跑批（v1）");
console.log("========================================");
console.log(` 跑法：  ${COMPLETE ? "【补全画像】测 Agent 有没有能力交卷" : "【真实路径】测用户进来会遇到什么"}`);
console.log(` 评测集：${path.relative(root, casesPath)}（${allCases.length} 条）`);
console.log(` 接口：  ${ENDPOINT}`);
console.log(` 超时：  ${TIMEOUT_MS}ms / 条`);
console.log(` 护栏：  rounds≤${AGENT_LIMITS.maxRounds} tools≤${AGENT_LIMITS.maxToolCalls} tokens≤${AGENT_LIMITS.tokenBudget}`);
console.log(` 工具：  ${[...ALL_TOOLS].join(" / ")}`);
console.log("----------------------------------------");
console.log(" 注意：Agent 一条 = 多次模型调用，比较慢也比较贵");
console.log("----------------------------------------");

const results = [];

for (let i = 0; i < allCases.length; i += 1) {
  const testCase = allCases[i];
  process.stdout.write(` [${String(i + 1).padStart(2, " ")}/${allCases.length}] ${testCase.id} ... `);

  const r = await runCase(testCase);
  results.push(r);

  if (r.fatal) {
    console.log("无法连接");
    console.log(`\n${r.error}\n`);
    process.exit(1);
  }
  if (r.error) {
    console.log("失败");
    console.log(`        ↳ ${r.error}`);
    continue;
  }

  const run = r.run;
  /* 跑完立刻判，边跑边看到哪条挂了，不用等最后汇总。
     把「补全前还缺几个字段」传进去，B3 才能判断这条路走得对不对。 */
  const { checks, errors } = checkAgentBehavior(run, { missingSlots: r.missingAfter.length });
  r.checks = checks;
  r.errors = errors;

  const passed = Object.values(checks).every(Boolean);
  console.log(
    `${passed ? "通过" : "未通过"}  status=${run.status} ` +
      `rounds=${run.usage?.rounds ?? "?"} tools=${run.usage?.toolCalls ?? "?"} ` +
      `tokens=${run.usage?.totalTokens ?? "?"} steps=${(run.trace ?? []).length} ` +
      `${r.latencyMs}ms ${costOf(run)}`,
  );
  for (const e of errors.slice(0, 3)) console.log(`        ↳ ${e}`);
  if (run.pending) console.log(`        ↳ 待回答字段：${run.pending.field}`);
}

/** 把一次 Agent 运行的 usage 换算成钱；算不出来时明确说"算不出"，不显示 0 */
function costOf(run) {
  const usage = normalizeUsage(run.usage);
  const est = estimateCost(MODEL, usage);
  return est ? formatCny(est.costCny) : "费用未知";
}

/* ---- 汇总 ---- */
console.log("");
console.log("========================================");
console.log(" 汇总");
console.log("========================================");

const ok = results.filter((r) => r.run);
let totalCost = 0;
let pricedCount = 0;
for (const r of ok) {
  const u = r.run.usage ?? {};
  const usage = normalizeUsage(r.run.usage);
  const est = estimateCost(MODEL, usage);
  if (est) {
    totalCost += est.costCny;
    pricedCount += 1;
  }
  const failedChecks = Object.entries(r.checks ?? {})
    .filter(([, v]) => !v)
    .map(([k]) => k);
  console.log(
    ` ${r.id.padEnd(30)} ${(failedChecks.length === 0 ? "Y" : "N").padEnd(2)} ` +
      `status=${String(r.run.status).padEnd(10)} ` +
      `缺字段=${r.missingBefore.length}→${r.missingAfter.length} ` +
      `rounds=${u.rounds} tools=${u.toolCalls} tokens=${u.totalTokens} ` +
      (est ? formatCny(est.costCny) : "费用未知"),
  );
  if (failedChecks.length > 0) console.log(`   ↳ 未过项：${failedChecks.join(",")}`);
  for (const e of r.errors ?? []) console.log(`   ↳ ${e}`);
}

const errored = results.filter((r) => r.error);
if (errored.length > 0) {
  console.log("");
  console.log(` 请求层失败：${errored.length} 条`);
  for (const r of errored) console.log(`   - ${r.id}：${r.error}`);
}

/* ---- 通过率与三态分布 ---- */
const total = results.length;
const passedCases = ok.filter((r) => Object.values(r.checks ?? {}).every(Boolean));
const rate = total === 0 ? 0 : (passedCases.length / total) * 100;

const byStatus = { done: 0, need_input: 0, degraded: 0 };
for (const r of ok) {
  if (byStatus[r.run.status] !== undefined) byStatus[r.run.status] += 1;
}

const avg = (key) => {
  if (ok.length === 0) return 0;
  return Math.round(ok.reduce((s, r) => s + (r.run.usage?.[key] ?? 0), 0) / ok.length);
};

console.log("");
console.log("----------------------------------------");
console.log(` 跑法：          ${COMPLETE ? "补全画像（withExtractedSlots）" : "真实路径（不补全）"}`);
console.log(` 用例数：        ${total}`);
console.log(` 通过：          ${passedCases.length}（${rate.toFixed(1)}%）`);
console.log(` 三态分布：      done=${byStatus.done}  need_input=${byStatus.need_input}  degraded=${byStatus.degraded}`);
console.log(` 护栏余量：      rounds 均值 ${avg("rounds")}/${AGENT_LIMITS.maxRounds}  ` +
  `tools 均值 ${avg("toolCalls")}/${AGENT_LIMITS.maxToolCalls}  ` +
  `tokens 均值 ${avg("totalTokens")}/${AGENT_LIMITS.tokenBudget}`);
if (pricedCount === ok.length && ok.length > 0) {
  console.log(` 本轮花费：      ${formatCny(totalCost)}（${ok.length} 条，均价 ${formatCny(totalCost / ok.length)}）`);
} else {
  console.log(` 本轮花费：      ${formatCny(totalCost)}（只有 ${pricedCount}/${ok.length} 条算出了价格）`);
}
console.log(` 价格来源：      ${MODEL}，抄表日 ${PRICE_TABLE_DATE}，含高峰价`);
console.log("----------------------------------------");

/* ---- 分路径提示：done 为 0 是要单独盯的现象 ---- */
if (ok.length > 0 && byStatus.done === 0) {
  console.log("");
  if (COMPLETE) {
    console.log(" ⚠ 已经补全画像，仍然一条都没交卷 —— 这不是缺数据能解释的，");
    console.log("   说明 Agent 在信息齐全的情况下依然走不到 finish，需要单独查。");
  } else {
    console.log(" 说明：本轮 done=0，全部停在提问。这是补全前的真实产品路径。");
    console.log(" 想测「Agent 有没有能力交卷」，加上 --complete 再跑一遍。");
    console.log(" 两遍结果要分开报，不能合成一个通过率。");
  }
}

/* ---- 自查：断言本身有没有在拦东西 ---- */
if (total > 0 && passedCases.length === total) {
  console.log("");
  console.log(" 提示：本轮全过。这不一定是好消息 —— 也可能是断言写太松。");
  console.log(" 判断办法：先跑 node scripts/eval-agent.mjs --selftest，确认断言拦得住异常态。");
}
console.log("");
