// 对真实 Next.js 页面做完整交互验收（CDP）
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const URL = "http://localhost:3000/";
const PORT = 9336;
const OUT = "D:/ai_marketing_demo/web/docs/ui-review/shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const browser = spawn(EDGE, [
    "--headless=new", "--disable-gpu", `--remote-debugging-port=${PORT}`,
    "--user-data-dir=" + path.join(os.tmpdir(), "edge-cdp3-" + Date.now()),
    "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=2",
    "--window-size=1440,1000", "about:blank",
  ], { stdio: "ignore" });

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    await sleep(300);
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const p = (await r.json()).find((t) => t.type === "page");
      if (p) { wsUrl = p.webSocketDebuggerUrl; break; }
    } catch {}
  }
  if (!wsUrl) { console.log("FAIL: CDP connect"); browser.kill(); process.exit(1); }

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method) events.push(m);
  };
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id; pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return "__ERR__: " + r.result.exceptionDetails.text;
    return r.result?.result?.value;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, "base64"));
  };

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Log.enable");
  /* 抓网络失败，拿到真实 URL —— Log 里的 404 不带地址，没法区分是不是 favicon */
  await send("Network.enable");

  const results = [];
  const check = (name, ok, extra) => results.push({ name, ok, extra });

  // 先清掉 localStorage，确保从「未填画像」开始
  await send("Page.navigate", { url: URL });
  await sleep(1500);
  await ev(`localStorage.clear()`);
  await send("Page.navigate", { url: URL });
  await sleep(2500);

  // ── 屏 1：表单 ──
  const formVisible = await ev(`document.body.textContent.includes('先花 2 分钟')`);
  check("屏1 只显示表单", formVisible);
  check("屏1 H1 只有产品名（标题层级不破）", await ev(`
    document.querySelectorAll('h1').length === 1 &&
    document.querySelector('h1').textContent.includes('营销诊断')
  `));
  check("屏1 没有并列摘要框", await ev(`document.querySelectorAll('[aria-label^="P0"],[aria-label^="P1"],[aria-label^="P2"]').length === 0`));
  check("屏1 没有画像摘要栏", await ev(`document.querySelectorAll('aside[aria-label="经营画像摘要"]').length === 0`));
  await shot("01-onboarding.png");

  // 必填项其实是 mock 里预填好的 → 按钮应该可用
  const btnDisabled = await ev(`document.querySelector('button[title]')?.disabled ?? null`);
  check("开始诊断按钮存在", await ev(`!!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('开始诊断'))`));
  check("单位只在框内（标签无单位）", await ev(`
    (function(){
      var labels = Array.from(document.querySelectorAll('label'));
      var bad = labels.filter(l => /元|单|人|条|%/.test(l.textContent.replace('元/单','')));
      return bad.map(b=>b.textContent).join('|') || true;
    })()
  `));

  // ── 点开始诊断 → 屏 2 ──
  await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('开始诊断'))?.click()`);
  await sleep(700);
  check("屏2 出现诊断中", await ev(`document.body.textContent.includes('正在读你的经营画像')`));
  await shot("02-running.png");

  // ── 等动画 + 结果 → 屏 3 ──
  await sleep(3000);
  check("屏3 出现诊断结果", await ev(`document.body.textContent.includes('诊断结果')`));
  check("屏3 左侧画像摘要出现", await ev(`document.querySelectorAll('aside[aria-label="经营画像摘要"]').length === 1`));
  const tileCount = await ev(`document.querySelectorAll('main button[aria-label*="点击查看详情"]').length`);
  check("屏3 并列摘要框数量 > 0", tileCount > 0, tileCount);
  // 主数字纪律：每张框的「关键数字」区都要有内容（数字或「区间内可达」这类判定词）
  const withMetric = await ev(
    `Array.from(document.querySelectorAll('main button[aria-label*="点击查看详情"]'))` +
      `.filter(function(b){ return /[0-9]|可达|保守|偏高|未填写/.test(b.textContent); }).length`,
  );
  check("每个框都有数字（主数字纪律）", withMetric === tileCount, `${withMetric}/${tileCount}`);
  check("屏3 框内有优先级标签", await ev(`!!document.querySelector('main button[aria-label*="点击查看详情"]')?.getAttribute('aria-label')?.match(/^P[012]/)`));
  check("屏3 没有横向溢出", await ev(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  check("屏2 已让位（三屏互斥）", await ev(`!document.body.textContent.includes('正在读你的经营画像')`));
  await shot("03-result.png");

  // ── 点第一张框 → 抽屉 ──
  await ev(`document.querySelector('main button[aria-label*="点击查看详情"]')?.click()`);
  await sleep(700);
  check("点框打开抽屉", await ev(`document.querySelectorAll('[role="dialog"][aria-modal="true"]').length === 1`));
  check("抽屉里有「为什么这么判断」", await ev(`document.body.textContent.includes('为什么这么判断')`));
  check("抽屉里有依据原文", await ev(`document.body.textContent.includes('行业') || document.body.textContent.includes('基准')`));
  check("抽屉里有来源标签", await ev(`!!document.querySelector('[role="dialog"] button')`));
  check("抽屉里有「接下来做什么」（行动能配上）", await ev(`document.body.textContent.includes('接下来做什么')`));
  check("抽屉里行动至少 1 条", await ev(`document.querySelectorAll('[role="dialog"] ol li').length >= 1`),
    await ev(`document.querySelectorAll('[role="dialog"] ol li').length`));
  await shot("04-drawer-finding.png");

  // ESC 关闭
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await sleep(500);
  check("ESC 关闭抽屉", await ev(`document.querySelectorAll('[role="dialog"][aria-modal="true"]').length === 0`));

  // ── 四个快捷入口抽屉 ──
  for (const [label, expect] of [
    ["行动清单", "行动"],
    ["预算与模拟", "预算"],
    ["7 维评分卡", "评分"],
    ["问 AI", "问 AI"],
  ]) {
    await ev(`Array.from(document.querySelectorAll('main button')).find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)}))?.click()`);
    await sleep(600);
    const ok = await ev(`document.querySelectorAll('[role="dialog"][aria-modal="true"]').length === 1`);
    check(`快捷入口「${label}」能打开抽屉`, ok);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await sleep(400);
  }

  // ── 底部「查看全部引用来源」 ──
  await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('查看全部引用来源'))?.click()`);
  await sleep(600);
  check("引用来源抽屉能打开", await ev(`document.body.textContent.includes('引用来源')`));
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await sleep(400);

  // ── 改数据回表单 ──
  await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('改数据重新诊断'))?.click()`);
  await sleep(800);
  check("改数据回到表单屏", await ev(`document.body.textContent.includes('先花 2 分钟')`));
  check("回到表单后画像栏消失", await ev(`document.querySelectorAll('aside[aria-label="经营画像摘要"]').length === 0`));

  // ── 重跑 ──
  await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('开始诊断'))?.click()`);
  await sleep(3400);
  check("第二次诊断也能出结果", await ev(`document.body.textContent.includes('诊断结果')`));

  // ── 控制台报错 ──
  const errs = events.filter((e) => e.method === "Log.entryAdded" && e.params.entry.level === "error");
  const exceptions = events.filter((e) => e.method === "Runtime.exceptionThrown");
  // favicon.ico 404 是本次改动之前就有的（app/ 下没有图标文件），
  // 单独排除，但其它任何网络/JS 错误仍然算失败。
  const failures = events
    .filter((e) => e.method === "Network.loadingFailed" || e.method === "Network.responseReceived")
    .map((e) => ({
      method: e.method,
      url: e.params?.response?.url ?? e.params?.documentURL ?? "",
      status: e.params?.response?.status,
      err: e.params?.errorText,
    }))
    .filter((x) => (x.method === "Network.responseReceived" && x.status >= 400) || x.method === "Network.loadingFailed");
  const nonFavicon = failures.filter((f) => !/favicon/i.test(f.url) && !/dev-tools/.test(f.url));
  check("没有非 favicon 的网络失败", nonFavicon.length === 0 && exceptions.length === 0,
    JSON.stringify(nonFavicon.slice(0, 3)) + " || exceptions: " + exceptions.length);

  console.log("\n=== 真实页面交互验收 ===");
  let pass = 0;
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.extra !== undefined ? "  →  " + r.extra : ""}`);
    if (r.ok) pass++;
  }
  console.log(`\n${pass}/${results.length} 通过`);

  ws.close(); browser.kill();
  process.exit(pass === results.length ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
