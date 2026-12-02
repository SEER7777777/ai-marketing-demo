// 抓取网络失败与 JS 执行错误，定位 hydration 失败根因
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;
async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map();
  const net = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === "Network.loadingFailed") net.push({ failed: true, id: msg.params.requestId, err: msg.params.errorText, type: msg.params.type });
    if (msg.method === "Network.responseReceived") {
      const r = msg.params.response;
      if (r.status >= 400 || r.url.includes(".js")) net.push({ url: r.url.replace("http://127.0.0.1:3000", ""), status: r.status, mime: r.mimeType });
    }
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send, net };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { send, net } = await openPage();
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(7000);

  const js = net.filter(n => n.url && n.url.includes(".js"));
  const bad = net.filter(n => n.status >= 400 || n.failed);
  console.log(`JS 请求 ${js.length} 个；失败/4xx+ ${bad.length} 个`);
  for (const b of bad.slice(0, 20)) console.log("  BAD", JSON.stringify(b).slice(0, 220));

  const probe = await send("Runtime.evaluate", {
    expression: `(() => {
      const el = document.querySelector('main');
      const all = el ? Object.getOwnPropertyNames(el).filter(k => k.startsWith('__react')) : [];
      const anyOnDoc = Object.getOwnPropertyNames(document.body).filter(k => k.startsWith('__react'));
      // 找一个明显是客户端的交互点，看它有没有事件监听
      const btn = [...document.querySelectorAll('button')].find(b => (b.textContent||'').includes('恢复示例数据'));
      return {
        reactOnMain: all, reactOnBody: anyOnDoc,
        btnFound: !!btn, btnProps: btn ? Object.getOwnPropertyNames(btn).filter(k=>k.startsWith('__react')) : [],
        nextFlight: typeof window.__next_f,
        hydrating: document.querySelector('[data-nextjs-router]') ? true : false,
      };
    })()`,
    returnByValue: true,
  });
  console.log("\nReact 挂载探针:", JSON.stringify(probe.result?.result?.value, null, 1));
  process.exit(0);
})();