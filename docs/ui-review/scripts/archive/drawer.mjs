// 抽屉与弹层：滚动到可见后再点，检查模态语义/焦点管理/滚动锁定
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
async function clickSel(send, expr, label) {
  const p = await ev(send, `(function(){
    var el = ${expr};
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    var r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return { offscreen: true };
    return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
  })()`, label);
  if (!p || p.offscreen) { console.log(" 无法定位:", label, JSON.stringify(p)); return false; }
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", buttons: 0, clickCount: 1 });
  return true;
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);

  console.log("=== 1. 打开依据抽屉 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('summary')).filter(function(s){ return (s.textContent||'').indexOf('查看依据与来源') >= 0; })[0]`, "summary");
  await sleep(600);
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){ return (b.textContent||'').indexOf('来源：') === 0; })[0]`, "chip");
  await sleep(1200);

  const drawer = await ev(send, `(function(){
    var aside = document.querySelector('aside');
    var dialogish = document.querySelector('[role="dialog"],[role="alertdialog"],[aria-modal]');
    var backdrops = [].slice.call(document.querySelectorAll('div')).filter(function(d){
      var cs = getComputedStyle(d);
      return cs.position === 'fixed' && (d.className||'').toString().indexOf('inset-0') >= 0;
    });
    return {
      asideExists: !!aside,
      asideRole: aside ? aside.getAttribute('role') : null,
      asideAriaModal: aside ? aside.getAttribute('aria-modal') : null,
      asideAriaLabel: aside ? aside.getAttribute('aria-label') : null,
      asideAriaLabelledby: aside ? aside.getAttribute('aria-labelledby') : null,
      dialogishTag: dialogish ? dialogish.tagName + ':' + dialogish.getAttribute('role') : null,
      backdropCount: backdrops.length,
      bodyOverflow: getComputedStyle(document.body).overflow,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      focusInside: aside ? aside.contains(document.activeElement) : null,
      activeEl: document.activeElement.tagName + '|' + (document.activeElement.textContent||'').trim().slice(0,20),
      scrollYBefore: window.scrollY,
    };
  })()`, "drawer");
  console.log(JSON.stringify(drawer, null, 1));

  console.log("\n=== 2. 抽屉内 Tab 焦点是否逃逸 ===");
  const escape = [];
  for (let i = 0; i < 12; i++) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await sleep(100);
    const w = await ev(send, `(function(){
      var a = document.activeElement; var aside = document.querySelector('aside');
      return { inAside: aside ? aside.contains(a) : null, el: a.tagName + '|' + (a.textContent||a.placeholder||'').trim().slice(0,16) };
    })()`, "tab" + i);
    if (w) escape.push(w.inAside === false ? "OUT:" + w.el : "in:" + w.el);
  }
  console.log(escape.join("\n "));

  console.log("\n=== 3. 背景是否可滚动（滚动锁定）===");
  await ev(send, `window.scrollTo(0, 600)`, "scroll");
  await sleep(300);
  const scrollState = await ev(send, `(function(){ return { scrollY: window.scrollY, asideScrollTop: [].slice.call(document.querySelectorAll('aside *')).filter(function(e){ return e.scrollHeight > e.clientHeight; }).length }; })()`, "scrollState");
  console.log(JSON.stringify(scrollState));

  console.log("\n=== 4. Esc 关闭 + 焦点归还 ===");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(800);
  console.log(JSON.stringify(await ev(send, `(function(){
    return { asideGone: !document.querySelector('aside'), activeEl: document.activeElement.tagName + '|' + (document.activeElement.textContent||'').trim().slice(0,24) };
  })()`, "esc"), null, 1));
  process.exit(0);
})();