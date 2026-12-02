// 读取 dev overlay 的真实文字（hydration 报错会显示在这里）+ 校验 chunk 完整性
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;
async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const msgs = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === "Runtime.consoleAPICalled") {
      msgs.push("[" + msg.params.type + "] " + msg.params.args.map(a => a.value ?? a.description ?? ("<" + a.type + ">")).join(" ").slice(0, 600));
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      msgs.push("[THROW] " + (d.exception?.description || d.text || "").slice(0, 800));
    }
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send, msgs };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { send, msgs } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(9000);

  const r = await send("Runtime.evaluate", {
    expression: `(() => {
      const p = document.querySelector('nextjs-portal');
      const sr = p && p.shadowRoot;
      const body = sr && sr.querySelector('body') || sr;
      const out = { portalText: '', dialogText: '', buttonLabels: [] };
      if (sr) {
        // 只取可见文本，跳过 style
        const clone = sr.cloneNode(true);
        clone.querySelectorAll('style').forEach(s => s.remove());
        out.portalText = (clone.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 1500);
        out.buttonLabels = [...sr.querySelectorAll('button')].map(b => (b.textContent||'').trim()).filter(Boolean).slice(0, 10);
        const dlg = sr.querySelector('[role="dialog"], [role="alertdialog"], .dialog, [data-nextjs-dialog]');
        if (dlg) out.dialogText = (dlg.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 1200);
      }
      out.nextFLen = (window.__next_f || []).length;
      out.reactKeyCount = (() => { let n = 0; for (const el of document.querySelectorAll('*')) { if (Object.getOwnPropertyNames(el).some(k => k.startsWith('__reactFiber$'))) n++; } return n; })();
      return out;
    })()`,
    returnByValue: true,
  });
  const v = r.result?.result?.value;
  console.log("=== overlay 文本 ===");
  console.log(v ? (v.portalText || "(空)") : "EVAL FAILED");
  console.log("\n=== overlay 按钮 ===", JSON.stringify(v.buttonLabels));
  console.log("\n=== 有 __reactFiber$ 的元素数 ===", v.reactKeyCount, "| __next_f len:", v.nextFLen);
  console.log("\n=== 控制台 ===");
  for (const m of msgs.slice(0, 30)) console.log(" ", m);

  // chunk 完整性
  console.log("\n=== chunk 校验 ===");
  const chunks = await send("Runtime.evaluate", {
    expression: `[...document.querySelectorAll('script[src]')].map(s => s.src.replace(location.origin, ''))`,
    returnByValue: true,
  });
  for (const c of chunks.result.result.value) {
    const url = "http://127.0.0.1:3000" + c;
    try {
      const res = await fetch(url);
      const txt = await res.text();
      console.log(` ${res.status} ${txt.length}b ${c.split('/').pop()}`);
    } catch (e) { console.log(" ERR", c, e.message); }
  }
  process.exit(0);
})();