// 移动端几何：触摸目标、Tab 栏、内容遮挡、横向溢出
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;
async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ev(send, expr, label) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) { console.log("  !! [" + label + "]", (r.result.exceptionDetails.exception?.description||"").slice(0,300)); return null; }
  return r.result?.result?.value;
}

const GEOM = `(function(){
  var vw = window.innerWidth, vh = window.innerHeight;
  var out = { vw: vw, vh: vh, scrollW: document.documentElement.scrollWidth, hOverflow: document.documentElement.scrollWidth > vw + 1 };

  // 横向溢出元素
  var over = [];
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i], r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.right > vw + 1) {
      var cs = getComputedStyle(el);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
      over.push({ tag: el.tagName.toLowerCase(), right: Math.round(r.right), w: Math.round(r.width), txt: (el.textContent||'').trim().slice(0, 24), cls: (el.className||'').toString().slice(0, 50) });
    }
  }
  out.overflowEls = over.slice(0, 10);
  out.overflowCount = over.length;

  // 触摸目标：小于 44x44 的可交互元素
  var small = [];
  var sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role="tab"], [role="checkbox"]';
  var nodes = document.querySelectorAll(sel);
  for (var j = 0; j < nodes.length; j++) {
    var n = nodes[j], b = n.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    if (b.height < 44 || b.width < 44) {
      small.push({
        tag: n.tagName.toLowerCase(),
        txt: (n.textContent || n.placeholder || n.getAttribute('aria-label') || '').trim().slice(0, 22),
        w: Math.round(b.width), h: Math.round(b.height),
        cls: (n.className||'').toString().slice(0, 45),
      });
    }
  }
  out.smallTargets = small;
  out.smallCount = small.length;

  // Tab 栏几何
  var tl = document.querySelector('[role="tablist"]');
  if (tl) {
    var tr = tl.getBoundingClientRect();
    out.tablist = { w: Math.round(tr.width), right: Math.round(tr.right), vw: vw,
      items: [].slice.call(tl.querySelectorAll('[role="tab"]')).map(function(t){ var x = t.getBoundingClientRect(); return { t: (t.textContent||'').trim(), w: Math.round(x.width), h: Math.round(x.height) }; }) };
  }

  // 固定/粘性元素是否遮挡
  var fixed = [];
  var f2 = document.querySelectorAll('*');
  for (var k = 0; k < f2.length; k++) {
    var cs2 = getComputedStyle(f2[k]);
    if (cs2.position === 'fixed' || cs2.position === 'sticky') {
      var rr = f2[k].getBoundingClientRect();
      if (rr.height > 0) fixed.push({ tag: f2[k].tagName.toLowerCase(), pos: cs2.position, h: Math.round(rr.height), top: Math.round(rr.top), z: cs2.zIndex, txt: (f2[k].textContent||'').trim().slice(0, 26) });
    }
  }
  out.fixedEls = fixed.slice(0, 8);
  out.pageH = document.documentElement.scrollHeight;
  return out;
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  for (const [w, h] of [[375, 812], [390, 844], [768, 1024], [1440, 900]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
    await send("Page.navigate", { url: "http://localhost:3000/" });
    await sleep(6000);
    const g = await ev(send, GEOM, "geom-" + w);
    console.log(`\n########## ${w}x${h} ##########`);
    if (!g) continue;
    console.log(` scrollW=${g.scrollW} (vw=${g.vw}) 横向溢出=${g.hOverflow} 溢出元素=${g.overflowCount} 页高=${g.pageH}`);
    for (const o of g.overflowEls) console.log(`   OVERFLOW ${o.tag} right=${o.right} w=${o.w} "${o.txt}"`);
    console.log(` 小触摸目标(<44px): ${g.smallCount} 个`);
    for (const s of g.smallTargets.slice(0, 10)) console.log(`   ${s.tag} ${s.w}x${s.h} "${s.txt}"`);
    if (g.tablist) console.log(` Tab 栏: w=${g.tablist.w} right=${g.tablist.right}/${g.tablist.vw} ` + JSON.stringify(g.tablist.items));
    console.log(` 固定/粘性: ${JSON.stringify(g.fixedEls)}`);
  }
  process.exit(0);
})();