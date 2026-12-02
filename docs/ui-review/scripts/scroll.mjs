// 用真实滚轮事件验证背景滚动锁定（scrollTo 是程序滚动，绕过 overflow:hidden）
const PORT = 9334;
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
async function ev(send, expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { err: (r.result.exceptionDetails.exception?.description||"").slice(0,200) };
  return r.result?.result?.value;
}
async function clickSel(send, expr) {
  const p = await ev(send, `(function(){ var el=${expr}; if(!el) return null; el.scrollIntoView({block:'center'}); var r=el.getBoundingClientRect(); if(!r.width||!r.height) return null; return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}; })()`);
  if (!p) return false;
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", buttons: 0, clickCount: 1 });
  return true;
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(8000);

  const wheel = async (x, y) => {
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 400 });
    await sleep(500);
  };

  console.log("=== A. 抽屉关闭时，滚轮能让页面滚动吗（基线）===");
  const baseScroll = await ev(send, `(function(){ window.scrollTo(0,300); return window.scrollY; })()`);
  await sleep(300);
  await wheel(200, 500); // 左栏上方，不落在可滚动子容器里
  const afterWheelOpen = await ev(send, `window.scrollY`);
  console.log(` 起始 ${baseScroll} → 滚轮后 ${afterWheelOpen}`, afterWheelOpen !== baseScroll ? "✓ 能滚（基线正常）" : "（没变化）");

  console.log("\n=== B. 打开抽屉后，同样在背景区域滚轮 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('summary')).filter(function(s){return (s.textContent||'').indexOf('查看依据与来源')>=0;})[0]`);
  await sleep(500);
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('来源：')===0;})[0]`);
  await sleep(1200);
  const beforeLock = await ev(send, `window.scrollY`);
  // 在抽屉左侧（遮罩区域）滚
  await wheel(150, 500);
  const afterLock = await ev(send, `window.scrollY`);
  console.log(` 打开后 ${beforeLock} → 背景滚轮后 ${afterLock}`, afterLock === beforeLock ? "✓ 背景已锁" : "✗ 背景仍在滚");

  console.log("\n=== C. 抽屉内部能否正常滚动 ===");
  const inner = await ev(send, `(function(){
    var a = document.querySelector('aside');
    if (!a) return null;
    var sc = [].slice.call(a.querySelectorAll('*')).filter(function(e){ return e.scrollHeight > e.clientHeight + 4; });
    return { scrollableCount: sc.length, firstScrollable: sc[0] ? { h: sc[0].scrollHeight, c: sc[0].clientHeight } : null };
  })()`);
  console.log(" ", JSON.stringify(inner));

  console.log("\n=== D. 关闭后背景恢复可滚 ===");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(700);
  const beforeC = await ev(send, `window.scrollY`);
  await wheel(200, 500);
  const afterC = await ev(send, `window.scrollY`);
  console.log(` 关闭后 ${beforeC} → 滚轮后 ${afterC}`, afterC !== beforeC ? "✓ 恢复滚动" : "✗ 仍锁着");
  process.exit(0);
})();