// 判断页面是否真的完成 hydration / React 是否在响应
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;
async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === "Runtime.consoleAPICalled") {
      logs.push({ type: msg.params.type, text: msg.params.args.map(a => a.value ?? a.description ?? a.type).join(" ").slice(0, 300) });
    }
    if (msg.method === "Runtime.exceptionThrown") {
      logs.push({ type: "EXCEPTION", text: (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || "").slice(0, 500) });
    }
    if (msg.method === "Log.entryAdded") {
      logs.push({ type: "LOG-" + msg.params.entry.level, text: (msg.params.entry.text || "").slice(0, 300) });
    }
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send, logs };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ev(send, expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __err: JSON.stringify(r.result.exceptionDetails).slice(0, 600) };
  return r.result?.result?.value;
}

(async () => {
  const { send, logs } = await openPage();
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(6000);

  console.log("=== 控制台 / 异常 ===");
  if (!logs.length) console.log(" (无输出)");
  for (const l of logs.slice(0, 25)) console.log(` [${l.type}] ${l.text}`);

  console.log("\n=== React 是否挂载 ===");
  const react = await ev(send, `(() => {
    const el = document.querySelector('main');
    const keys = el ? Object.keys(el).filter(k => k.startsWith('__react')) : [];
    const root = document.querySelector('#__next, [data-reactroot]');
    return {
      reactKeysOnMain: keys,
      hasReactFiber: keys.some(k => k.includes('Fiber')),
      nextData: !!window.__NEXT_DATA__,
      scripts: [...document.scripts].map(s => s.src.split('/').pop()).filter(Boolean).slice(0, 6),
    };
  })()`);
  console.log(JSON.stringify(react, null, 1));

  console.log("\n=== 受控输入是否驱动派生计算（毛利率 60% -> ？） ===");
  const before = await ev(send, `(() => {
    const p = [...document.querySelectorAll('p')].map(e => (e.textContent||'').trim()).find(t => t.startsWith('毛利率'));
    return p || null;
  })()`);
  const setInput = await ev(send, `(() => {
    const inp = document.querySelector('input[type="number"]');
    if (!inp) return 'no input';
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, '200');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return 'set to 200';
  })()`);
  await sleep(1200);
  const after = await ev(send, `(() => {
    const p = [...document.querySelectorAll('p')].map(e => (e.textContent||'').trim()).find(t => t.startsWith('毛利率'));
    const inp = document.querySelector('input[type="number"]');
    return { resultLine: p || null, inputValue: inp?.value, liveStats: (document.querySelector('b.tabular-nums')?.textContent || '') };
  })()`);
  console.log(" before:", JSON.stringify(before));
  console.log(" setInput:", setInput);
  console.log(" after:", JSON.stringify(after, null, 1));

  console.log("\n=== 展开 <details> 是否原生可用 ===");
  const det = await ev(send, `(() => {
    const d = [...document.querySelectorAll('details')].find(x => (x.querySelector('summary')?.textContent||'').includes('计算公式'));
    if (!d) return 'not found';
    const before = d.open;
    d.querySelector('summary').click();
    return { before, after: d.open, contentH: Math.round(d.getBoundingClientRect().height) };
  })()`);
  console.log(JSON.stringify(det));
  process.exit(0);
})();