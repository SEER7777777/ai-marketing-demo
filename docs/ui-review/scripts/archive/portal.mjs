// 检查 nextjs-portal 的 shadow DOM（dev overlay 若报错会在这里）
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
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(9000);

  const r = await send("Runtime.evaluate", {
    expression: `(() => {
      const p = document.querySelector('nextjs-portal');
      const sr = p && p.shadowRoot;
      const out = { portalExists: !!p, hasShadow: !!sr };
      if (sr) {
        out.shadowText = (sr.textContent||'').trim().slice(0, 600);
        out.shadowHTML = sr.innerHTML.slice(0, 800);
      }
      out.scripts = [...document.querySelectorAll('script')].map(s => ({
        src: (s.src||'').replace('http://127.0.0.1:3000',''),
        inlineLen: s.textContent.length,
        type: s.type || null,
        selfClose: s.getAttribute('src') ? 'src' : 'inline',
      })).slice(0, 40);
      // RSC flight 数据在 <script>self.__next_f.push(...)</script>
      out.nextFPushScripts = [...document.querySelectorAll('script')].filter(s => (s.textContent||'').includes('__next_f')).length;
      out.reactLoaded = typeof window.React !== 'undefined';
      out.rootEls = [...document.querySelectorAll('body > *')].map(e => e.tagName + '#' + e.id + '.' + (e.className||'').toString().slice(0,30));
      return out;
    })()`,
    returnByValue: true,
  });
  console.log(JSON.stringify(r.result?.result?.value, null, 1));
  process.exit(0);
})();