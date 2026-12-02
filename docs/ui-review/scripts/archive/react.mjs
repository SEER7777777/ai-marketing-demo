// 严格判定 React 是否在响应：多种事件派发方式 + 多种控件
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
  if (r.result?.exceptionDetails) return { __err: JSON.stringify(r.result.exceptionDetails).slice(0, 500) };
  return r.result?.result?.value;
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(7000);
  await send("Page.bringToFront");

  console.log("=== 1. Fiber 存在性（React 19 私有键） ===");
  const fiber = await ev(send, `(() => {
    const scan = (el) => Object.getOwnPropertyNames(el).filter(k => k.startsWith('__react'));
    const results = {};
    for (const sel of ['main','body','#__next','[role="tab"]','button']) {
      const el = document.querySelector(sel);
      results[sel] = el ? scan(el) : 'no el';
    }
    // 全量扫描一遍 body 下是否有任何元素带 react 键
    let hits = 0, sample = null;
    for (const el of document.querySelectorAll('*')) {
      const k = Object.getOwnPropertyNames(el).filter(x => x.startsWith('__react'));
      if (k.length) { hits++; if (!sample) sample = { tag: el.tagName, keys: k.slice(0,3) }; }
    }
    return { perSelector: results, elementsWithReactKeys: hits, sample };
  })()`);
  console.log(JSON.stringify(fiber, null, 1));

  console.log("\n=== 2. 真实鼠标点击 tab（含 pointer 事件序列） ===");
  const rect = await ev(send, `(() => {
    const t = [...document.querySelectorAll('[role="tab"]')].find(e => (e.textContent||'').trim() === '预算');
    const r = t.getBoundingClientRect();
    return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
  })()`);
  console.log(" 目标坐标:", JSON.stringify(rect));
  const { x, y } = rect;
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(1200);
  const afterMouse = await ev(send, `(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')].map(t => (t.textContent||'').trim() + '=' + (t.getAttribute('aria-selected')));
    const panel = document.querySelector('[role="tabpanel"]');
    return { tabs, panelHead: (panel?.querySelector('h2')?.textContent||'').trim(), activeEl: document.activeElement?.tagName + ':' + (document.activeElement?.textContent||'').trim().slice(0,12) };
  })()`);
  console.log(" 结果:", JSON.stringify(afterMouse, null, 1));

  console.log("\n=== 3. 检查 React 根容器与 SSR 标记 ===");
  const root = await ev(send, `(() => {
    const main = document.querySelector('main');
    return {
      mainParent: main?.parentElement?.tagName + '.' + (main?.parentElement?.className||'').toString().slice(0,50),
      bodyChildren: [...document.body.children].map(e => e.tagName + (e.id?'#'+e.id:'')),
      nextFPushCount: [...document.querySelectorAll('script')].filter(s => (s.textContent||'').includes('__next_f.push')).length,
      nextFLen: (window.__next_f||[]).length,
      // Next.js 客户端 router 是否初始化
      hasRouter: !!(window.next && window.next.router),
      chunkLoadErrors: window.__NEXT_CHUNK_ERRORS || null,
    };
  })()`);
  console.log(JSON.stringify(root, null, 1));

  console.log("\n=== 4. 直接点一个普通 React 按钮（恢复示例数据） ===");
  const b = await ev(send, `(() => {
    localStorage.setItem('ai-marketing-copilot:profile:v1', JSON.stringify({ storeName: 'XXX' }));
    const t = [...document.querySelectorAll('button')].find(e => (e.textContent||'').includes('恢复示例数据'));
    const r = t.getBoundingClientRect();
    if (r.y < 0 || r.y > window.innerHeight) t.scrollIntoView({ block: 'center' });
    const r2 = t.getBoundingClientRect();
    return { x: Math.round(r2.x + r2.width/2), y: Math.round(r2.y + r2.height/2), vh: window.innerHeight };
  })()`);
  console.log(" 按钮坐标:", JSON.stringify(b));
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: b.x, y: b.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(1500);
  const ls = await ev(send, `(() => ({ stored: localStorage.getItem('ai-marketing-copilot:profile:v1'), header: (document.querySelector('summary')?.textContent||'').trim().slice(0,40) }))()`);
  console.log(" 点击后 localStorage:", (ls.stored||'').slice(0,60), "| header:", ls.header);
  process.exit(0);
})();