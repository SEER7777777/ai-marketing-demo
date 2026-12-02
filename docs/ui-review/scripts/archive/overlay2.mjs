// 读取 dev overlay 的真实文字 + chunk 完整性（带异常输出）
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

async function ev(send, expr, label) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) {
    console.log("  !! eval error [" + label + "]:", (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || "").slice(0, 400));
    return null;
  }
  return r.result?.result?.value;
}

const PROBE = `
(function(){
  var p = document.querySelector('nextjs-portal');
  var sr = p && p.shadowRoot;
  var text = '';
  var buttons = [];
  if (sr) {
    var clone = sr.cloneNode(true);
    var styles = clone.querySelectorAll('style');
    for (var i = 0; i < styles.length; i++) styles[i].parentNode.removeChild(styles[i]);
    text = (clone.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 1600);
    var bs = sr.querySelectorAll('button');
    for (var j = 0; j < bs.length && j < 10; j++) buttons.push((bs[j].textContent || '').trim());
  }
  var fiberCount = 0;
  var all = document.querySelectorAll('*');
  for (var k = 0; k < all.length; k++) {
    var names = Object.getOwnPropertyNames(all[k]);
    for (var n = 0; n < names.length; n++) { if (names[n].indexOf('__reactFiber$') === 0) { fiberCount++; break; } }
  }
  return { portalText: text, buttons: buttons, fiberCount: fiberCount, nextFLen: (window.__next_f || []).length };
})()
`;

(async () => {
  const { send, msgs } = await openPage();
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(9000);

  const v = await ev(send, PROBE, "overlay");
  console.log("=== overlay 文本 ===");
  console.log(v ? (v.portalText || "(空)") : "(探测失败)");
  if (v) {
    console.log("\n=== overlay 按钮 ===", JSON.stringify(v.buttons));
    console.log("=== reactFiber 元素数 ===", v.fiberCount, "| __next_f len:", v.nextFLen);
  }

  console.log("\n=== 控制台/异常 ===");
  if (!msgs.length) console.log(" (无)");
  for (const m of msgs.slice(0, 25)) console.log(" ", m);

  console.log("\n=== chunk 校验 ===");
  const chunks = await ev(send, `(function(){ var a = document.querySelectorAll('script[src]'); var o = []; for (var i=0;i<a.length;i++) o.push(a[i].src.replace(location.origin,'')); return o; })()`, "chunks");
  if (chunks) {
    for (const c of chunks) {
      try {
        const res = await fetch("http://127.0.0.1:3000" + c);
        const txt = await res.text();
        console.log(` ${res.status} ${String(txt.length).padStart(7)}b  ${c.split('/').pop().slice(0, 60)}`);
      } catch (e) { console.log(" ERR", c, e.message); }
    }
  }
  process.exit(0);
})();