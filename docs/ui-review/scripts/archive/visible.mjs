// 排除 headless 假象：强制可见/聚焦后重新判定 hydration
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
  var n = 0, sample = null;
  var all = document.querySelectorAll('main *, main');
  for (var i=0;i<all.length;i++){
    var k = Object.getOwnPropertyNames(all[i]);
    for (var j=0;j<k.length;j++){ if (k[j].indexOf('__reactFiber$') === 0) { n++; if(!sample) sample = all[i].tagName; break; } }
  }
  return { fibersInMain: n, sample: sample, visibility: document.visibilityState, hasFocus: document.hasFocus() };
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });

  for (const wait of [2000, 4000, 8000, 15000]) {
    await sleep(wait === 2000 ? 2000 : wait - (wait === 4000 ? 2000 : wait === 8000 ? 4000 : 8000));
    const s = await ev(send, FIBERS, "fiber@" + wait);
    console.log(`t=${wait}ms`, JSON.stringify(s));
  }

  // 强制一次布局/绘制，再点
  await ev(send, `(function(){ document.body.getBoundingClientRect(); return 1; })()`);
  const rect = await ev(send, `(function(){
    var t = [].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){ return (e.textContent||'').trim() === '预算'; })[0];
    var r = t.getBoundingClientRect();
    return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), vh: window.innerHeight };
  })()`, "rect");
  console.log("预算 tab:", JSON.stringify(rect));
  if (rect) {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y, button: "none" });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: rect.x, y: rect.y, button: "left", buttons: 1, clickCount: 1 });
    await sleep(60);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rect.x, y: rect.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(1500);
    console.log("点击后:", JSON.stringify(await ev(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).map(function(t){ return (t.textContent||'').trim()+'='+t.getAttribute('aria-selected'); })`, "after")));
  }
  process.exit(0);
})();