// 判断客户端引导是否真正执行（turbopack runtime / react root / push 消费）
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

const PROBE = `
(function(){
  var out = {};
  out.nextF = typeof window.__next_f;
  out.nextFLen = window.__next_f ? window.__next_f.length : null;
  out.nextFIsArray = Array.isArray(window.__next_f);
  out.hasNextR = typeof window.__next_r;
  out.turbopackRequire = typeof window.__turbopack_require__;
  var tk = Object.keys(window).filter(function(k){ return k.indexOf('__turbopack') >= 0 || k.indexOf('TURBOPACK') >= 0; });
  out.turbopackKeys = tk.slice(0, 8);
  out.reactHook = !!window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (window.__REACT_DEVTOOLS_GLOBAL_HOOK__) {
    try {
      var r = window.__REACT_DEVTOOLS_GLOBAL_HOOK__.renderers;
      out.rendererCount = r ? r.size : 'no renderers map';
      out.rendererKeys = r ? Array.from(r.keys()) : null;
    } catch (e) { out.rendererErr = String(e).slice(0, 120); }
  }
  // 关键：RSC 内联脚本文本是否还在 DOM 里（执行过不代表被消费）
  var scripts = [].slice.call(document.querySelectorAll('script:not([src])'));
  out.inlineScriptCount = scripts.length;
  out.inlineHasPush = scripts.filter(function(s){ return (s.textContent||'').indexOf('__next_f') >= 0; }).length;
  // 是否有 <template> 或隐藏的错误标记
  out.bodyDirectText = document.body.innerText.slice(0, 60);
  return out;
})()
`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(9000);
  console.log("=== 客户端引导状态 ===");
  console.log(JSON.stringify(await ev(send, PROBE, "boot"), null, 1));

  console.log("\n=== 逐个 chunk 语法/执行健康检查（fetch 后在页面里 eval 会污染，仅取大小与前缀）===");
  const info = await ev(send, `(function(){
    var scripts = [].slice.call(document.querySelectorAll('script[src]'));
    return scripts.map(function(s){ return s.src.replace(location.origin,''); });
  })()`, "list");
  for (const c of (info || []).slice(0, 6)) {
    const res = await fetch("http://127.0.0.1:3000" + c);
    const t = await res.text();
    console.log(` ${c.split('/').pop().slice(0,45)} -> ${res.status}, ${t.length}b, starts: ${JSON.stringify(t.slice(0, 60))}`);
  }
  process.exit(0);
})();