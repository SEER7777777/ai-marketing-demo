// 验证抽屉 / 弹层的模态语义、焦点陷阱、滚动锁定、焦点归还
const PORT = 9334;
const base = `http://127.0.0.1:${PORT}`;
const URL = "http://localhost:3000/";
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
  if (r.result?.exceptionDetails) { console.log(" !![" + label + "]", (r.result.exceptionDetails.exception?.description||"").slice(0,250)); return null; }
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
const TABKEY = async (shift = false) => {
  await sleep(0);
};

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  await sleep(8000);

  console.log("=== 1. 打开抽屉前的焦点 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('summary')).filter(function(s){return (s.textContent||'').indexOf('查看依据与来源')>=0;})[0]`);
  await sleep(600);
  const trig = await ev(send, `(function(){
    var chip = [].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('来源：')===0;})[0];
    if(!chip) return null;
    chip.id = 'trigger-chip';
    return { text: (chip.textContent||'').trim().slice(0,24) };
  })()`, "chip");
  console.log(" 触发 chip:", JSON.stringify(trig));
  await clickSel(send, `document.getElementById('trigger-chip')`);
  await sleep(1200);

  console.log("\n=== 2. 抽屉模态语义 ===");
  console.log(JSON.stringify(await ev(send, `(function(){
    var a = document.querySelector('aside');
    if(!a) return { aside: false };
    var labels = a.getAttribute('aria-labelledby');
    return {
      aside: true,
      role: a.getAttribute('role'),
      ariaModal: a.getAttribute('aria-modal'),
      ariaLabelledby: labels,
      labelledText: labels ? (document.getElementById(labels)||{}).textContent : null,
      bodyOverflow: getComputedStyle(document.body).overflow,
      focusInAside: a.contains(document.activeElement),
      activeEl: document.activeElement.tagName + '|' + ((document.activeElement.textContent||'').trim().slice(0,20) || document.activeElement.getAttribute('aria-label')),
    };
  })()`, "drawer"), null, 1));

  console.log("\n=== 3. 焦点陷阱：连按 12 次 Tab ===");
  const seq = [];
  for (let i = 0; i < 12; i++) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await sleep(110);
    const w = await ev(send, `(function(){
      var a=document.querySelector('aside');
      var el=document.activeElement;
      return { inAside: a ? a.contains(el) : false, el: el.tagName + '|' + ((el.textContent||'').trim().slice(0,16) || el.getAttribute('aria-label') || '') };
    })()`, "t" + i);
    seq.push(w);
  }
  const escaped = seq.filter((s) => s && !s.inAside);
  console.log(` 焦点跑出抽屉 ${escaped.length} 次`, escaped.length === 0 ? "✓ 陷阱生效" : JSON.stringify(escaped));
  console.log(" 轨迹:", seq.map((s) => s.el).join(" → "));

  console.log("\n=== 4. 背景滚动是否锁定 ===");
  const scrollLock = await ev(send, `(function(){
    var before = window.scrollY;
    window.scrollTo(0, 800);
    return { before: before, after: window.scrollY, bodyOverflow: getComputedStyle(document.body).overflow };
  })()`, "lock");
  console.log(JSON.stringify(scrollLock));

  console.log("\n=== 5. Esc 关闭 + 焦点归还 ===");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(900);
  console.log(JSON.stringify(await ev(send, `(function(){
    var el = document.activeElement;
    return {
      asideGone: !document.querySelector('aside'),
      bodyOverflow: getComputedStyle(document.body).overflow,
      focusReturnedTo: el.id === 'trigger-chip' ? '触发它的 chip ✓' : (el.tagName + '|' + (el.textContent||'').trim().slice(0,20)),
    };
  })()`, "esc"), null, 1));

  console.log("\n=== 6. 加载态按钮 disabled ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('跑单次模型版')>=0;})[0]`);
  await sleep(900);
  console.log(JSON.stringify(await ev(send, `(function(){
    var btns = [].slice.call(document.querySelectorAll('button')).filter(function(b){
      var t=(b.textContent||'').trim();
      return t==='跑单次模型版' || t==='用 Agent 重新诊断';
    });
    return { count: btns.length, disabled: btns.filter(function(b){return b.disabled;}).length,
             statusRole: document.querySelectorAll('[role="status"]').length };
  })()`, "loading"), null, 1));
  process.exit(0);
})();