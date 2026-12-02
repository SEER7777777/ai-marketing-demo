// 浅色守卫：断言「本项目只做浅色」这件事在编译产物和真实渲染上都成立。
//
// 为什么不能只靠 DOM 比对：全项目渲染出来的 DOM 里**没有任何元素带 dark: 类**，
// 所以哪怕 dark: 变体被改成跟随系统偏好，页面上也看不出颜色差异——DOM 比对会永远通过，
// 是个空测试。真正能反映 @custom-variant dark 那行的，是编译出来的 CSS 本身。
//
// 于是本脚本分两部分：
//   A. 产物检查（关键）：读 dev server 编译出的 CSS，断言
//      - 存在 `.dark\:xxx:is(.dark *)` 这种"被 .dark 祖先限定"的写法；
//      - 不存在 @media (prefers-color-scheme: dark)。
//      删掉 globals.css 里的 @custom-variant dark 行，这里立刻失败（已实测）。
//   B. 渲染检查（兜底）：把系统偏好模拟成浅色/深色各测一遍，整个 DOM 的样式指纹必须一致。
//
// 两个踩过的坑：
//   1. 颜色一律用 canvas 取色（toRgb），不要用正则解析 getComputedStyle().color：
//      Tailwind v4 的色值可能是 oklch()，Chrome 在 computed style 里会原样保留，
//      正则匹配 rgb() 会拿到 null，算出假结果。
//   2. 不要用 curl 拉 /_next/static/chunks/xxx.css 来判断产物——dev server 会回一个
//      缓存的空响应（103 字节）。要用就用 Cache-Control: no-cache，或者直接读磁盘上的
//      .next/dev/static/chunks/xxx.css（本脚本走的是磁盘读取）。
//
// 前置：dev server 跑在 localhost:3000，无头 Edge 开在 9334。

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const PORT = 9334;
const base = `http://127.0.0.1:${PORT}`;
const URL = "http://localhost:3000/";
const PROJECT = process.cwd();

async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.filter((t) => t.type === "page").find((t) => t.url.includes("localhost")) || list.find((t) => t.type === "page");
  if (!page) throw new Error("找不到可用的页面 target，请先启动无头 Edge（--remote-debugging-port=9334）");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) =>
    new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROBE = [
  "(function(){",
  "  var cv=document.createElement('canvas');cv.width=cv.height=1;",
  "  var ctx=cv.getContext('2d',{willReadFrequently:true});",
  "  var cache=new Map();",
  "  function toRgb(css){ if(cache.has(css))return cache.get(css); var o=null;",
  "    try{ctx.clearRect(0,0,1,1);ctx.fillStyle='#000';ctx.fillStyle=css;ctx.fillRect(0,0,1,1);",
  "      var d=ctx.getImageData(0,0,1,1).data;o=[d[0],d[1],d[2],d[3]/255];}catch(e){o=null;}",
  "    cache.set(css,o);return o;}",
  "  function rgbStr(c){return 'rgb('+c[0]+','+c[1]+','+c[2]+')';}",
  "  // 跳过 Next.js 开发期注入的节点：它们有自己的样式表、自己跟随 prefers-color-scheme 变色，",
  "  // 跟我们的界面无关，生产环境也不存在。",
  "  function isDevOnly(el){var t=el.tagName||'';",
  "    return t.indexOf('NEXTJS-PORTAL')===0 || t.indexOf('NEXT-ROUTE-ANNOUNCER')===0",
  "      || !!(el.closest && el.closest('nextjs-portal'));}",
  "  var all=document.querySelectorAll('*');",
  "  var sig=[];",
  "  var darkClassUsers=[], darkUtilityUsers=[];",
  "  for(var i=0;i<all.length;i++){",
  "    var el=all[i]; if(isDevOnly(el)) continue;",
  "    var cls=(el.getAttribute&&el.getAttribute('class'))||'';",
  "    if(/(^|\\s)dark(\\s|$)/.test(cls)) darkClassUsers.push(el.tagName);",
  "    if(/dark:/.test(cls)) darkUtilityUsers.push(el.tagName+'.'+cls.slice(0,30));",
  "    var cs=getComputedStyle(el);",
  "    var fg=toRgb(cs.color); var bg=toRgb(cs.backgroundColor); var bd=toRgb(cs.borderTopColor);",
  "    sig.push(i+':'+el.tagName+':'+(fg?rgbStr(fg):'-')+':'+(bg?rgbStr(bg)+'@'+bg[3].toFixed(2):'-')+':'+(bd?rgbStr(bd):'-'));",
  "  }",
  "  return {",
  "    prefersDark: window.matchMedia('(prefers-color-scheme: dark)').matches,",
  "    elementCount: sig.length,",
  "    signature: sig.join('|'),",
  "    darkClassUsers: darkClassUsers.length,",
  "    darkUtilityUsers: darkUtilityUsers.slice(0,5),",
  "    darkUtilityCount: darkUtilityUsers.length,",
  "  };",
  "})()",
].join("\n");

// ── A0. 源码检查 ───────────────────────────────────────────────────────
// dev server 的文件监视器有时不重建 CSS。那种情况下"源码已经改错了、产物还是旧的"，
// 只查产物会假通过。所以先直接查源码，它不会过期。
function checkSource() {
  const path = join(PROJECT, "app", "globals.css");
  if (!existsSync(path)) return { ok: false, reason: `找不到 ${path}` };
  const src = readFileSync(path, "utf8");
  const hasVariant = /^\s*@custom-variant\s+dark\s*\(\s*&:is\(\.dark \*\)\s*\)\s*;/m.test(src);
  const hasDarkBlock = /^\s*\.dark\s*\{/m.test(src);
  if (!hasVariant) {
    return { ok: false, reason: "app/globals.css 里找不到 `@custom-variant dark (&:is(.dark *));`：dark: 变体会退回跟随系统深色偏好" };
  }
  if (hasDarkBlock) {
    return { ok: false, reason: "app/globals.css 里又出现了 `.dark { … }` 变量块：本项目已确认只做浅色，若真要恢复深色请先补开关并重跑全部对比度检查" };
  }
  return { ok: true };
}

// ── A. 产物检查 ────────────────────────────────────────────────────────
// 页面上引用的 CSS 名字形如 /_next/static/chunks/app_globals_xxxx.css，
// 磁盘位置是 .next/dev/static/chunks/app_globals_xxxx.css。
function checkCssArtifact(html) {
  const links = [...new Set((html.match(/\/_next\/static\/[^"']+\.css/g) || []))];
  if (links.length === 0) return { ok: false, reason: "页面 HTML 里找不到 CSS 链接", results: [] };

  const results = [];
  for (const link of links) {
    const name = link.split("/").pop();
    const candidates = [
      join(PROJECT, ".next", "dev", "static", "chunks", name),
      join(PROJECT, ".next", "static", "chunks", name),
    ];
    const path = candidates.find((p) => existsSync(p));
    if (!path) { results.push({ link, ok: false, reason: `磁盘上找不到产物：${candidates[0]}` }); continue; }
    const css = readFileSync(path, "utf8");
    const sizes = { path, bytes: css.length };
    if (css.length < 5000) { results.push({ link, ...sizes, ok: false, reason: "产物过小，可能没编译成功" }); continue; }

    const scoped = /:is\(\.dark \*\)/.test(css);
    const pcsDark = /@media[^{]*prefers-color-scheme:\s*dark/.test(css);
    const unscopedDarkUtil = /\.dark\\:[a-zA-Z0-9\\/_-]+(?![^{]*:is\(\.dark \*\))/.test(css);

    if (pcsDark) {
      results.push({ link, ...sizes, ok: false, reason: "CSS 里出现了 @media (prefers-color-scheme: dark)：dark: 变体已退回跟随系统偏好（globals.css 的 @custom-variant dark 被删了？）" });
    } else if (!scoped) {
      results.push({ link, ...sizes, ok: false, reason: "CSS 里找不到 :is(.dark *) 限定写法：dark: 变体的作用域已经不是「.dark 后代」了" });
    } else {
      results.push({ link, ...sizes, ok: true, scopedCount: (css.match(/:is\(\.dark \*\)/g) || []).length, unscopedHint: unscopedDarkUtil });
    }
  }
  return { ok: results.every((r) => r.ok), results };
}

(async () => {
  let bad = 0;

  console.log("═══ A0. 源码检查 ═══");
  const src = checkSource();
  console.log(` ${src.ok ? "PASS" : "FAIL"}  app/globals.css 的 @custom-variant dark 与 .dark 变量块状态`);
  if (!src.ok) { console.log(`        ${src.reason}`); bad++; }

  console.log("\n═══ A. 编译产物检查 ═══");
  const html = await (await fetch(URL, { headers: { "Cache-Control": "no-cache" } })).text();
  const art = checkCssArtifact(html);
  for (const r of art.results) {
    console.log(` ${r.ok ? "PASS" : "FAIL"}  ${r.link}`);
    if (r.ok) console.log(`        ${r.bytes} 字节，:is(.dark *) 出现 ${r.scopedCount} 次，无 prefers-color-scheme 深色媒体查询`);
    else { console.log(`        ${r.reason}`); bad++; }
  }
  if (art.results.length === 0) { console.log(` FAIL  ${art.reason}`); bad++; }

  console.log("\n═══ B. 渲染检查（兜底）═══");
  const { send } = await openPage();
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });

  let ready = false;
  for (let i = 0; i < 40; i++) {
    await sleep(700);
    const r = await send("Runtime.evaluate", {
      expression: "document.querySelectorAll('h1,h2').length >= 3 && document.querySelectorAll('input').length >= 5",
      returnByValue: true,
    });
    if (r.result?.result?.value === true) { ready = true; break; }
  }
  if (!ready) {
    console.log(" FAIL  页面在 28 秒内没有渲染出内容（先看 dev server 是否报错）");
    process.exit(1);
  }

  async function probe(label, scheme) {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    await sleep(1100);
    const r = await send("Runtime.evaluate", { expression: PROBE, returnByValue: true });
    if (r.result?.exceptionDetails) {
      console.log(` FAIL  [${label}] 探针异常：${(r.result.exceptionDetails.exception?.description || "").slice(0, 200)}`);
      return null;
    }
    const v = r.result?.result?.value;
    console.log(` ${label}：prefersDark=${v.prefersDark}  被检查元素=${v.elementCount}  带 .dark 类的元素=${v.darkClassUsers}  带 dark: 工具类的元素=${v.darkUtilityCount}`);
    return v;
  }

  const light = await probe("浅色偏好", "light");
  const dark = await probe("深色偏好", "dark");

  if (!light || !dark) { console.log("\n探针失败，无法判定 ✗"); process.exit(1); }

  const checks = [
    ["深色偏好确实被模拟到了", dark.prefersDark === true],
    ["浅色偏好确实被模拟到了", light.prefersDark === false],
    ["渲染出来的 DOM 里没有元素带 .dark 类", dark.darkClassUsers === 0],
    ["两次探测元素数量一致（DOM 没变）", light.elementCount === dark.elementCount],
    ["系统深色偏好下整个 DOM 的样式指纹完全一致", light.signature === dark.signature],
  ];
  if (light.signature !== dark.signature) {
    const a = light.signature.split("|"), b = dark.signature.split("|");
    let shown = 0;
    for (let i = 0; i < Math.max(a.length, b.length) && shown < 6; i++) {
      if (a[i] !== b[i]) { console.log(`   变了的元素#${i}：浅色=${a[i] || "(无)"}  深色=${b[i] || "(无)"}`); shown++; }
    }
  }

  for (const [name, ok] of checks) { console.log(` ${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) bad++; }

  console.log(bad === 0
    ? "\n全部通过：产物里 dark: 仍被 .dark 限定，且渲染不受系统深色偏好影响 ✓"
    : `\n${bad} 项失败：浅色保证被破坏了 ✗`);
  process.exit(bad === 0 ? 0 : 1);
})();
