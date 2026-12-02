/**
 * 离线测试总入口
 *
 * 【为什么需要它】
 * 之前跑测试要先记住 7 个脚本名，还得记得哪个能离线跑、哪个要联网。
 * 结果就是：改完代码只跑其中一两个，剩下的回归要靠记忆 —— 而记忆不可靠。
 *
 * 【分组原则】
 *   offline/  —— 纯函数与纯数据，不联网、不读 API key，任何机器任何时间都能跑。
 *                改完代码先跑这一组，秒级出结果。
 *   online/   —— 要调真实模型（eval.mjs / eval-adversarial.mjs），
 *                依赖 .env 里的 key，跑一次要花钱且慢。默认不跑。
 *
 * 用法：
 *   node scripts/test-all.cjs           只跑离线组（默认）
 *   node scripts/test-all.cjs --online  离线组 + 联网组
 *   node scripts/test-all.cjs --list    只列出会跑哪些，不执行
 *
 * 退出码：有任何一组失败就返回 1，方便以后接 CI 或 pre-commit。
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");

const args = new Set(process.argv.slice(2));
const LIST_ONLY = args.has("--list");
const WITH_ONLINE = args.has("--online");

/**
 * 用例清单。
 *
 * 每条都写清「它防的是什么」—— 脚本名本身看不出价值，
 * 半年后你只会看到一串文件名，不知道该不该删。写在这里就不会忘。
 */
const OFFLINE = [
  {
    file: "test-severity.cjs",
    guard: "严重度定档：按 p50/p75 分档、浮点边界、Top3 排序",
  },
  {
    file: "test-diagnose-missing.cjs",
    guard: "缺数据不被伪造成具体数字（核销率 0%、内容产能不足）",
  },
  {
    file: "test-omitted.cjs",
    guard: "Top3 截断后仍报告省略条数，且不搞挂模型版校验",
  },
  {
    file: "test-prompts.cjs",
    guard: "v1 冻结未被改动；v3 = v2 + 严重度口径；Agent 版同一口径",
  },
  {
    file: "test-derive-finding.cjs",
    guard: "结论字段推导：宁可留空也不配错指标",
  },
  {
    file: "test-gate.cjs",
    guard: "承诺词闸门：只拦真承诺，放过否定与引用",
  },
  {
    file: "test-cost.cjs",
    guard: "成本估算：已配价格的模型能算出金额",
  },
];

/**
 * 联网组。
 *
 * 这两个不是单元测试，是跑真实模型的评测脚本，产出 CSV。
 * 默认不跑，因为：要 key、要钱、要几分钟，而且结果依赖模型版本，
 * 不适合当「改一行代码就验一下」的反馈回路。
 */
const ONLINE = [
  { file: "eval.mjs", guard: "主评测集：通过率 / 耗时 / token 成本" },
  { file: "eval-adversarial.mjs", guard: "对抗集：越权指令、承诺词、编造来源" },
];

function runOne(entry) {
  const filePath = path.join(ROOT, "scripts", entry.file);

  if (!fs.existsSync(filePath)) {
    return { ok: false, ms: 0, tail: `脚本不存在：${entry.file}` };
  }

  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [filePath], {
    cwd: ROOT,
    encoding: "utf8",
    /* 大一点，避免输出被截断后看不到真正的失败原因 */
    maxBuffer: 20 * 1024 * 1024,
  });
  const ms = Date.now() - startedAt;

  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  const combined = `${stdout}\n${stderr}`.trim();
  const lines = combined.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const tail = lines.slice(-1)[0] ?? "";

  return { ok: result.status === 0, ms, tail, output: combined };
}

function pad(text, width) {
  /* 中文字符占两格，简单按长度补会让列对不齐，这里按显示宽度补 */
  let widthNow = 0;
  for (const ch of text) widthNow += /[\u4e00-\u9fa5]/.test(ch) ? 2 : 1;
  return text + " ".repeat(Math.max(0, width - widthNow));
}

function printPlan(title, entries) {
  console.log(`\n${title}`);
  for (const entry of entries) {
    console.log(`  ${pad(entry.file, 26)} ${entry.guard}`);
  }
}

if (LIST_ONLY) {
  printPlan("离线组（默认执行）", OFFLINE);
  printPlan("联网组（需 --online）", ONLINE);
  console.log("");
  process.exit(0);
}

const failures = [];
let passed = 0;

console.log("=".repeat(66));
console.log("离线组");
console.log("=".repeat(66));

for (const entry of OFFLINE) {
  process.stdout.write(pad(entry.file, 26));
  const r = runOne(entry);
  if (r.ok) {
    passed += 1;
    console.log(`✓ ${pad(`${r.ms}ms`, 8)} ${r.tail}`);
  } else {
    console.log(`✗ ${pad(`${r.ms}ms`, 8)} ${r.tail}`);
    failures.push({ entry, r });
  }
}

if (WITH_ONLINE) {
  console.log("\n" + "=".repeat(66));
  console.log("联网组（会调用真实模型，产生费用）");
  console.log("=".repeat(66));

  for (const entry of ONLINE) {
    process.stdout.write(pad(entry.file, 26));
    const r = runOne(entry);
    if (r.ok) {
      passed += 1;
      console.log(`✓ ${pad(`${r.ms}ms`, 8)} ${r.tail}`);
    } else {
      console.log(`✗ ${pad(`${r.ms}ms`, 8)} ${r.tail}`);
      failures.push({ entry, r });
    }
  }
}

console.log("\n" + "-".repeat(66));

if (failures.length === 0) {
  console.log(`✅ 全部通过：${passed} 个测试脚本`);
  process.exit(0);
}

console.log(`❌ ${failures.length} 个脚本失败 / 共 ${passed + failures.length} 个\n`);

/* 失败时把每个脚本的完整输出打出来，不要只给最后一行 —— 那通常看不出原因 */
for (const { entry, r } of failures) {
  console.log("=".repeat(66));
  console.log(`失败：${entry.file}`);
  console.log(`防的是：${entry.guard}`);
  console.log("=".repeat(66));
  console.log(r.output ?? "(无输出)");
  console.log("");
}

process.exit(1);
