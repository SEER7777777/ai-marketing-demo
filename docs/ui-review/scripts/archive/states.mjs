// 截取关键状态：抽屉打开、Tab 切换后、移动端各 Tab
import { writeFileSync } from "node:fs";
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
async function ev(send, expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return null;
  return r.result?.result?.value;
}
async function clickSel(send, expr) {
  const p = await ev(send, `(function(){ var el = ${expr}; if(!el) return null; el.scrollIntoView({block:'center'}); var r = el.getBoundingClientRect(); if(!r.width||!r.height) return null; return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}; })()`);
  if (!p) return false;
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", buttons: 0, clickCount: 1 });
  return true;
}
async function shot(send, w, h, out, full) {
  const sh = await ev(send, `document.documentElement.scrollHeight`);
  const params = { format: "png", captureBeyondViewport: true };
  if (full) params.clip = { x: 0, y: 0, width: w, height: Math.min(sh, 7000), scale: 1 };
  const s = await send("Page.captureScreenshot", params);
  writeFileSync(out, Buffer.from(s.result.data, "base64"));
  console.log("  ->", out);
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");

  // 桌面：预算 Tab
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='预算';})[0]`);
  await sleep(1200);
  await ev(send, `window.scrollTo(0,0)`);
  await sleep(400);
  await shot(send, 1440, 1000, ".review/s-budget-1440.png", false);

  // 桌面：抽屉
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='诊断';})[0]`);
  await sleep(800);
  await clickSel(send, `[].slice.call(document.querySelectorAll('summary')).filter(function(s){return (s.textContent||'').indexOf('查看依据与来源')>=0;})[0]`);
  await sleep(500);
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('来源：')===0;})[0]`);
  await sleep(1200);
  await shot(send, 1440, 1000, ".review/s-drawer.png", false);

  // 桌面：问 AI
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(600);
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='问 AI';})[0]`);
  await sleep(1000);
  await ev(send, `window.scrollTo(0,0)`);
  await sleep(300);
  await shot(send, 1440, 1000, ".review/s-askai.png", false);

  // 移动端
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);
  await shot(send, 390, 844, ".review/s-m390-top.png", false);
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='预算';})[0]`);
  await sleep(1200);
  await ev(send, `document.querySelector('[role="tablist"]').scrollIntoView({block:'start'})`);
  await sleep(400);
  await shot(send, 390, 844, ".review/s-m390-budget.png", false);
  process.exit(0);
})();