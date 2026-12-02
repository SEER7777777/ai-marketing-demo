// 对比 127.0.0.1 与 localhost：判断 hydration 失败是否为跨源限制造成的环境假象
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

const FIBERS = `(function(){
  var n = 0;
  var all = document.querySelectorAll('*');
  for (var i=0;i<all.length;i++){
    var k = Object.getOwnPropertyNames(all[i]);
    for (var j=0;j<k.length;j++){ if (k[j].indexOf('__reactFiber$') === 0) { n++; break; } }
  }
  return { elementsWithFiber: n };
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.bringToFront");

  for (const host of ["http://localhost:3000/", "http://127.0.0.1:3000/"]) {
    console.log("\n###### " + host + " ######");
    await send("Page.navigate", { url: host });
    await sleep(9000);
    const f = await ev(send, FIBERS, "fiber-" + host);
    console.log(" 纤维节点:", JSON.stringify(f));

    const rect = await ev(send, `(function(){
      var t = [].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){ return (e.textContent||'').trim() === '预算'; })[0];
      if (!t) return null;
      var r = t.getBoundingClientRect();
      return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
    })()`, "rect-" + host);
    if (!rect) { console.log(" 找不到预算 tab"); continue; }
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y, button: "none" });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: rect.x, y: rect.y, button: "left", buttons: 1, clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rect.x, y: rect.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(1500);
    const after = await ev(send, `(function(){
      var tabs = [].slice.call(document.querySelectorAll('[role="tab"]')).map(function(t){ return (t.textContent||'').trim()+'='+t.getAttribute('aria-selected'); });
      var panel = document.querySelector('[role="tabpanel"]');
      return { tabs: tabs, panelHead: (panel ? (panel.querySelector('h2')||{}).textContent : '') || '' };
    })()`, "after-" + host);
    console.log(" 点「预算」后:", JSON.stringify(after));
  }
  process.exit(0);
})();