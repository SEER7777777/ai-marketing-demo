// 直接遍历 shadow DOM 取文本（不经 cloneNode），并检查是否有错误对话框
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
  if (r.result?.exceptionDetails) { console.log("  !! [" + label + "]", (r.result.exceptionDetails.exception?.description||"").slice(0,400)); return null; }
  return r.result?.result?.value;
}

const READ_SHADOW = `
(function(){
  var p = document.querySelector('nextjs-portal');
  if (!p || !p.shadowRoot) return { ok: false, reason: 'no portal / no shadowRoot' };
  var sr = p.shadowRoot;
  var texts = [];
  (function walk(node){
    if (!node) return;
    if (node.nodeType === 3) {
      var t = (node.textContent || '').replace(/\\s+/g, ' ').trim();
      if (t) texts.push(t);
      return;
    }
    if (node.nodeType !== 1) return;
    var tag = node.tagName.toLowerCase();
    if (tag === 'style' || tag === 'script' || tag === 'link') return;
    for (var i = 0; i < node.childNodes.length; i++) walk(node.childNodes[i]);
  })(sr);
  var buttons = [];
  var bs = sr.querySelectorAll('button, [role="button"]');
  for (var i = 0; i < bs.length; i++) buttons.push((bs[i].textContent || '').replace(/\\s+/g,' ').trim().slice(0, 40));
  return {
    ok: true,
    combined: texts.join(' | ').slice(0, 2500),
    nodeCount: texts.length,
    buttons: buttons.slice(0, 12),
    hasDialog: !!sr.querySelector('[role="dialog"], [role="alertdialog"]'),
  };
})()
`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(9000);

  const v = await ev(send, READ_SHADOW, "shadow");
  console.log("=== dev overlay shadow DOM 文本 ===");
  console.log(JSON.stringify(v, null, 1));

  console.log("\n=== 点击「用 Agent 重新诊断」是否发网络请求（判断 React 是否活着）===");
  await send("Network.enable");
  const rect = await ev(send, `(function(){
    var t = [].slice.call(document.querySelectorAll('button')).filter(function(b){ return (b.textContent||'').indexOf('用 Agent 重新诊断') >= 0; })[0];
    if (!t) return null;
    t.scrollIntoView({ block: 'center' });
    var r = t.getBoundingClientRect();
    return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
  })()`, "btn");
  console.log(" 按钮坐标:", JSON.stringify(rect));
  if (rect) {
    const netReqs = [];
    // 监听网络
    const { send: send2 } = { send };
    await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
    await sleep(6000);
    // 重新定位
    const r2 = await ev(send, `(function(){
      var t = [].slice.call(document.querySelectorAll('button')).filter(function(b){ return (b.textContent||'').indexOf('用 Agent 重新诊断') >= 0; })[0];
      if (!t) return null;
      t.scrollIntoView({ block: 'center' });
      var r = t.getBoundingClientRect();
      return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
    })()`, "btn2");
    if (r2) {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: r2.x, y: r2.y, button: "left", buttons: 1, clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: r2.x, y: r2.y, button: "left", buttons: 0, clickCount: 1 });
      await sleep(2500);
      const state = await ev(send, `(function(){
        return {
          statusText: (document.body.innerText.match(/Agent 正在查行业基准[^\\n]*/) || [''])[0].slice(0, 60),
          loadingSpinner: document.querySelectorAll('.animate-spin').length,
          bodyText: document.body.innerText.slice(0, 80),
        };
      })()`, "state");
      console.log(" 点击后状态:", JSON.stringify(state, null, 1));
    }
  }
  process.exit(0);
})();