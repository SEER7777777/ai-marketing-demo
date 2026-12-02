// 诊断：谁在拦截点击？tab 元素坐标上是谁？手工操作能否切换？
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
async function ev(send, expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __err: JSON.stringify(r.result.exceptionDetails).slice(0, 600) };
  return r.result?.result?.value;
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(5000);

  const info = await ev(send, `(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find(e => (e.textContent||'').trim() === '行动');
    if (!tab) return 'no tab';
    const r = tab.getBoundingClientRect();
    const cx = Math.round(r.x + r.width/2), cy = Math.round(r.y + r.height/2);
    const hit = document.elementFromPoint(cx, cy);
    const describe = (el) => el ? el.tagName.toLowerCase() + '[' + ((el.className||'').toString().slice(0,60)) + ']' + ' "' + (el.textContent||'').trim().slice(0,16) + '"' : null;
    // 逐层列出该点上所有元素（含 pointer-events 状态）
    const stack = [];
    let n = hit;
    while (n && stack.length < 6) { stack.push({ d: describe(n), pe: getComputedStyle(n).pointerEvents, pos: getComputedStyle(n).position, z: getComputedStyle(n).zIndex }); n = n.parentElement; }
    return {
      tabRect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      center: { cx, cy },
      hitElement: describe(hit),
      hitIsTabDescendant: tab.contains(hit),
      stack,
      tabAttrs: { role: tab.getAttribute('role'), ariaSelected: tab.getAttribute('aria-selected'), dataActive: tab.hasAttribute('data-active'), tabindex: tab.getAttribute('tabindex'), disabled: tab.getAttribute('aria-disabled') },
      tablistDisplay: getComputedStyle(tab.parentElement).display,
    };
  })()`);
  console.log("=== tab 命中测试 ===");
  console.log(JSON.stringify(info, null, 1));

  console.log("\n=== 直接调用 el.click() 后状态 ===");
  const direct = await ev(send, `(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find(e => (e.textContent||'').trim() === '行动');
    tab.click();
    return 'clicked';
  })()`);
  await sleep(1200);
  const after = await ev(send, `(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')].map(t => (t.textContent||'').trim() + ':' + (t.getAttribute('aria-selected')||t.hasAttribute('data-active')));
    const panels = [...document.querySelectorAll('[role="tabpanel"]')].map(p => ({ h: Math.round(p.getBoundingClientRect().height), hiddenAttr: p.hasAttribute('hidden'), display: getComputedStyle(p).display, head: (p.querySelector('h2')?.textContent||'').trim().slice(0,20), len: (p.textContent||'').length }));
    return { tabs, panels };
  })()`);
  console.log(JSON.stringify(after, null, 1));

  console.log("\n=== 检查 base-ui Tabs 的 data 属性约定 ===");
  const dom = await ev(send, `(() => {
    const list = document.querySelector('[role="tablist"]');
    const tab = document.querySelector('[role="tab"]');
    const panel = document.querySelector('[role="tabpanel"]');
    return {
      listAttrs: list ? [...list.attributes].map(a => a.name + '=' + a.value.slice(0,50)) : null,
      tabAttrs: tab ? [...tab.attributes].map(a => a.name + '=' + a.value.slice(0,50)) : null,
      panelAttrs: panel ? [...panel.attributes].map(a => a.name + '=' + a.value.slice(0,50)) : null,
      panelCount: document.querySelectorAll('[role="tabpanel"]').length,
      tabCount: document.querySelectorAll('[role="tab"]').length,
    };
  })()`);
  console.log(JSON.stringify(dom, null, 1));

  console.log("\n=== Next.js 开发指示器是否遮挡 ===");
  const ns = await ev(send, `(() => {
    const found = [...document.querySelectorAll('*')].filter(e => {
      const cs = getComputedStyle(e);
      return cs.position === 'fixed' && parseInt(cs.zIndex || '0', 10) > 100;
    }).map(e => ({ tag: e.tagName, cls: (e.className||'').toString().slice(0,70), z: getComputedStyle(e).zIndex, rect: (r=>({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}))(e.getBoundingClientRect()) }));
    return found;
  })()`);
  console.log(JSON.stringify(ns, null, 1));
  process.exit(0);
})();