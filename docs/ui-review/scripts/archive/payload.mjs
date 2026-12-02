// 检查 __next_f 载荷脚本为何未执行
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
(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(6000);
  const r = await send("Runtime.evaluate", {
    expression: `(() => {
      const scripts = [...document.querySelectorAll('script')];
      const withPush = scripts.filter(s => (s.textContent||'').includes('__next_f'));
      return {
        total: scripts.length,
        pushScripts: withPush.map(s => ({
          textLen: s.textContent.length,
          head: s.textContent.slice(0, 220),
          tail: s.textContent.slice(-160),
          type: s.type || null,
          replaceable: s.getAttribute('data-rsc') || null,
        })),
        nextF: (window.__next_f || []).length,
        nextFType: typeof window.__next_f,
        // Next 的 SSR 数据脚本常见 id 是 _R_
        rScript: (document.querySelector('script#_R_')||{}).textContent?.slice(0, 300) || null,
      };
    })()`,
    returnByValue: true,
  });
  console.log(JSON.stringify(r.result?.result?.value, null, 1));
  process.exit(0);
})();