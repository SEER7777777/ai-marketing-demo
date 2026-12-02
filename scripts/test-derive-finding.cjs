/**
 * 结论字段推导的单元测试（B2 · lib/engine/derive-finding.ts）
 *
 * 为什么必须单测而不是点页面测：
 *   推导函数是纯函数，同样的输入永远同样输出。点页面只能看到「这次推得对不对」，
 *   改一个关键词就可能让另一条推错，而且肉眼看不出来。
 *   这里把边界一条条钉住，以后改关键词表能立刻知道有没有撞坏别的。
 *
 * 为什么用 typescript 现场转译：
 *   和 test-gate.cjs 一样，项目里已有 typescript，不值得为测试再引一套构建。
 *
 * 运行：node scripts/test-derive-finding.cjs
 */

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

/* ---------- 1. 内存转译，不落盘 ---------- */
const TS_SOURCE = fs.readFileSync(path.join(ROOT, "lib/engine/derive-finding.ts"), "utf8");
/* 只留 import 的 type 部分：转译后 require 会失效，所以直接把类型 import 去掉 */
const STRIPPED = TS_SOURCE.replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, "");
const JS_SOURCE = ts.transpileModule(STRIPPED, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: "derive-finding.ts",
}).outputText;

const mod = { exports: {} };
new Function("module", "exports", JS_SOURCE)(mod, mod.exports);
const { deriveCategory, deriveMetricKey, deriveSummary, fillFindingFields, SUMMARY_MAX } =
  mod.exports;

/* ---------- 2. 极简断言 ---------- */
let pass = 0;
let fail = 0;
const failures = [];

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass++;
  } else {
    fail++;
    failures.push(`  ${label}\n    期望 ${e}\n    实际 ${a}`);
  }
}

function ok(cond, label) {
  if (cond) pass++;
  else {
    fail++;
    failures.push(`  ${label}`);
  }
}

/* ============================================================
   一、分类推导
   ============================================================ */
console.log("=== 分类推导 ===");

eq(
  deriveCategory({
    title: "达人探店吃掉了 45%的预算，太集中了",
    detail: "每月 ¥9,000 投向达人探店。",
    evidence: "",
  }),
  "预算结构",
  "达人占比 → 预算结构",
);

eq(
  deriveCategory({
    title: "核销率 55% 未进入行业前 25%",
    detail: "核销率决定投放出去的钱有多少真正变成到店生意。",
    evidence: "行业前 25% 核销率为 62%",
  }),
  "到店转化",
  "核销率 → 到店转化",
);

eq(
  deriveCategory({
    title: "复购率 18% 高于行业中位，有做二次触达的基础",
    detail: "已经有相对健康的复购基础。",
    evidence: "行业中位 13%",
  }),
  "复购",
  "复购率 → 复购",
);

eq(
  deriveCategory({
    title: "直播开得太少，拉来的流量承接不住",
    detail: "直播间是核销转化效率较高的承接场景。",
    evidence: "竞品每月直播 8 场",
  }),
  "直播承接",
  "直播 → 直播承接（即使正文提到核销，也应归直播）",
);

eq(
  deriveCategory({
    title: "自己拍的视频太少，只能花钱找人拍",
    detail: "门店账号每周产出 2 条。",
    evidence: "行业每周内容条数中位 3 条",
  }),
  "内容产能",
  "内容条数 → 内容产能",
);

eq(
  deriveCategory({
    title: "本地推一点没投，这是同行还没占的位子",
    detail: "本地推按人群和地理定向。",
    evidence: "当前本地推投入为 0",
  }),
  "新渠道",
  "本地推 → 新渠道",
);

eq(
  deriveCategory({
    title: "搜索和团购卡信息没填全，周末客人正好在这儿找你",
    detail: "搜索和团购卡承接高意愿客人。",
    evidence: "当前搜索投入 ¥2,000",
  }),
  "搜索承接",
  "团购卡/搜索 → 搜索承接",
);

eq(
  deriveCategory({
    title: "客单价 ¥120 还能往上走一点，试试双人套餐",
    detail: "适合用 168-198 元双人套餐做价格锚点。",
    evidence: "行业客单价中位 ¥95",
  }),
  "客单价",
  "客单价 → 客单价",
);

console.log("=== 分类：推不出来时必须返回 undefined，不许瞎猜 ===");

eq(
  deriveCategory({ title: "诊断结论", detail: "一句话", evidence: "" }),
  undefined,
  "没有任何关键词 → undefined（展示层会显示「其他」）",
);

eq(
  deriveCategory({ title: "", detail: "", evidence: "" }),
  undefined,
  "全空 → undefined，不崩",
);

/* ============================================================
   二、指标推导（严格模式，核心是「宁缺不错」）
   ============================================================ */
console.log("=== 指标推导（严格模式）===");

eq(
  deriveMetricKey({
    title: "核销率 55% 未进入行业前 25%",
    detail: "",
    evidence: "",
  }),
  "redemptionRate",
  "标题含「核销率」→ redemptionRate",
);

eq(
  deriveMetricKey({
    title: "复购率 18% 高于行业中位",
    detail: "",
    evidence: "",
  }),
  "repeatRate",
  "标题含「复购率」→ repeatRate",
);

eq(
  deriveMetricKey({
    title: "达人探店吃掉了 45%的预算，太集中了",
    detail: "",
    evidence: "",
  }),
  "creatorShare",
  "「吃掉了…预算」→ creatorShare（关键：不能因为含「预算」就配 monthlyBudget）",
);

eq(
  deriveMetricKey({
    title: "月预算 ¥20,000 覆盖 5 个渠道偏紧",
    detail: "",
    evidence: "",
  }),
  "monthlyBudget",
  "标题含「月预算」→ monthlyBudget",
);

eq(
  deriveMetricKey({
    title: "客单价 ¥120 还能往上走一点",
    detail: "",
    evidence: "",
  }),
  "grossMarginRate",
  "标题含「客单价」→ grossMarginRate",
);

console.log("=== 指标：这些必须留空（宁缺不错）===");

eq(
  deriveMetricKey({
    title: "搜索和团购卡信息没填全",
    detail: "当前搜索投入 ¥2,000，占预算 10%。",
    evidence: "",
  }),
  undefined,
  "搜索类结论 → 留空（7 个指标里没有「搜索占比」，硬配就是伪造因果）",
);

eq(
  deriveMetricKey({
    title: "直播开得太少，拉来的流量承接不住",
    detail: "直播月投入 ¥4,000，与核销率无关。",
    evidence: "",
  }),
  undefined,
  "直播类结论 → 留空（不能因为正文提到「核销率」就配）",
);

eq(
  deriveMetricKey({
    title: "本地推一点没投",
    detail: "月预算 ¥20,000，核销率 55%。",
    evidence: "",
  }),
  undefined,
  "本地推 → 留空（正文里出现「月预算」「核销率」都不算，只看标题）",
);

eq(
  deriveMetricKey({
    title: "内容产能不足",
    detail: "",
    evidence: "",
  }),
  undefined,
  "内容产能 → 留空（没有直接对应的指标）",
);

eq(deriveMetricKey({ title: "", detail: "", evidence: "" }), undefined, "空标题 → 留空，不崩");

/* ============================================================
   三、摘要推导
   ============================================================ */
console.log("=== 摘要推导 ===");

const s1 = deriveSummary({
  title: "核销率 55% 未进入行业前 25%",
  detail: "核销率决定投放出去的钱有多少真正变成到店生意，当前有约 45% 的成交未到店核销。",
  evidence: "",
});
ok(s1.startsWith("核销率决定"), `取 detail 第一句：${s1}`);
ok(s1.length <= SUMMARY_MAX + 1, `长度不超 ${SUMMARY_MAX}：实际 ${s1.length}`);

const s2 = deriveSummary({
  title: "标题够用",
  detail: "短",
  evidence: "",
});
eq(s2, "标题够用", "detail 第一句不足 8 字 → 退回用 title");

const s3 = deriveSummary({
  title: "某标题",
  detail:
    "这是一段特别长的正文，它一直说一直说，说到超过四十个字还不肯停，所以必须被截断才不会再往下长，否则卡片就被撑爆了。",
  evidence: "",
});
ok(s3.length <= SUMMARY_MAX + 1, `超长正文被截断到 ${s3.length} 字`);
ok(!s3.endsWith("，"), "截断后不以逗号结尾");

eq(deriveSummary({ title: "", detail: "", evidence: "" }), "", "全空 → 空字符串");

/* ============================================================
   四、fillFindingFields 的幂等性与不覆盖
   ============================================================ */
console.log("=== fillFindingFields ===");

const withAll = {
  id: "p1",
  title: "核销率 55% 未进入行业前 25%",
  detail: "核销率决定投放出去的钱。",
  evidence: "行业前 25% 为 62%",
  severity: "high",
  sourceIds: [],
  category: "到店转化",
  metricKey: "redemptionRate",
  summary: "手写摘要",
};

const untouched = fillFindingFields([withAll])[0];
eq(untouched.category, "到店转化", "已有 category 不被覆盖");
eq(untouched.metricKey, "redemptionRate", "已有 metricKey 不被覆盖");
eq(untouched.summary, "手写摘要", "已有 summary 不被覆盖");

const bare = {
  id: "p1",
  title: "核销率 55% 未进入行业前 25%",
  detail: "核销率决定投放出去的钱有多少真正变成到店生意。",
  evidence: "行业前 25% 为 62%",
  severity: "high",
  sourceIds: [],
};

const filled = fillFindingFields([bare])[0];
eq(filled.category, "到店转化", "缺 category → 推导补齐");
eq(filled.metricKey, "redemptionRate", "缺 metricKey → 推导补齐");
ok(typeof filled.summary === "string" && filled.summary.length > 0, "缺 summary → 推导补齐");

/* 幂等：跑两遍结果一样 */
const twice = fillFindingFields(fillFindingFields([bare]))[0];
eq(twice, filled, "跑两遍结果一致（幂等）");

/* 不修改入参 */
ok(bare.category === undefined, "原对象没被修改（纯函数）");

/* ============================================================
   五、回归：规则版 8 条结论的手写映射必须被保留
   ============================================================ */
console.log("=== 回归：规则版手写值不被推导覆盖 ===");

const ruleFindings = [
  { title: "达人探店吃掉了 45%的预算，太集中了", category: "预算结构", metricKey: "creatorShare" },
  { title: "直播开得太少", category: "直播承接", metricKey: "goalFeasibility" },
  { title: "核销率 55% 未进入行业前 25%", category: "到店转化", metricKey: "redemptionRate" },
  { title: "本地推一点没投", category: "新渠道", metricKey: "monthlyBudget" },
].map((x) => ({
  ...x,
  id: "x",
  detail: "正文",
  evidence: "依据",
  severity: "high",
  sourceIds: [],
}));

const kept = fillFindingFields(ruleFindings);
eq(
  kept.map((f) => f.category),
  ["预算结构", "直播承接", "到店转化", "新渠道"],
  "规则版手写的 category 全部保留",
);
eq(
  kept.map((f) => f.metricKey),
  ["creatorShare", "goalFeasibility", "redemptionRate", "monthlyBudget"],
  "规则版手写的 metricKey 全部保留（哪怕推导推不出来也不覆盖）",
);

/* ---------- 结果 ---------- */
console.log("\n" + "=".repeat(60));
if (fail === 0) {
  console.log(`✅ 全部通过：${pass} 项断言`);
} else {
  console.log(`❌ ${fail} 项失败 / ${pass} 项通过\n`);
  for (const f of failures) console.log(f);
  process.exitCode = 1;
}
