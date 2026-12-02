// 收尾核查：Tab ARIA 关联、checkbox 可访问名与命中区、标题层级、文档标题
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

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);

  console.log("=== 1. Tab ARIA 关联 ===");
  console.log(JSON.stringify(await ev(send, `(function(){
    var tabs = [].slice.call(document.querySelectorAll('[role="tab"]'));
    var panels = [].slice.call(document.querySelectorAll('[role="tabpanel"]'));
    return {
      tabCount: tabs.length, panelCount: panels.length,
      tabsWithAriaControls: tabs.filter(function(t){ return !!t.getAttribute('aria-controls'); }).length,
      panelIds: panels.map(function(p){ return p.id || null; }),
      tabTargets: tabs.map(function(t){ return t.getAttribute('aria-controls'); }),
      rovingTabindex: tabs.map(function(t){ return t.tabIndex; }),
      tablistLabel: (function(){ var l = document.querySelector('[role="tablist"]'); return l ? l.getAttribute('aria-label') : null; })(),
    };
  })()`, "tabs"), null, 1));

  console.log("\n=== 2. 行动 Tab：checkbox 可访问名与命中区 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='行动';})[0]`);
  await sleep(1200);
  console.log(JSON.stringify(await ev(send, `(function(){
    var cb = document.querySelector('[role="checkbox"]');
    if (!cb) return 'no checkbox';
    var r = cb.getBoundingClientRect();
    var cs = getComputedStyle(cb, '::after');
    return {
      size: Math.round(r.width) + 'x' + Math.round(r.height),
      ariaLabel: cb.getAttribute('aria-label'),
      ariaLabelledby: cb.getAttribute('aria-labelledby'),
      role: cb.getAttribute('role'),
      accessibleNameEmpty: !cb.getAttribute('aria-label') && !cb.getAttribute('aria-labelledby'),
      afterPseudo: { w: cs.width, h: cs.height, inset: cs.top + '/' + cs.left },
      itemHasText: (cb.closest('li') ? (cb.closest('li').innerText||'').slice(0,40) : null),
    };
  })()`, "checkbox"), null, 1));

  console.log("\n=== 3. 标题层级 ===");
  console.log(JSON.stringify(await ev(send, `(function(){
    var hs = [].slice.call(document.querySelectorAll('h1,h2,h3,h4,h5,h6'));
    return { docTitle: document.title, list: hs.map(function(h){ var r = h.getBoundingClientRect(); return { lvl: h.tagName, txt: (h.textContent||'').trim().slice(0,26), visible: r.width>0 && r.height>0 }; }) };
  })()`, "headings"), null, 1));

  console.log("\n=== 4. 更多 Tab 的文案与实际控件是否对得上 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='更多';})[0]`);
  await sleep(1200);
  console.log(JSON.stringify(await ev(send, `(function(){
    var p = document.querySelector('[role="tabpanel"]');
    var slider = p ? p.querySelector('[data-slot="slider"]') : null;
    return {
      hintText: (function(){ var h = p ? p.querySelector('p') : null; return h ? (h.textContent||'').trim().slice(0,60) : null; })(),
      cardHint: (function(){ var h2 = p ? p.querySelector('h2') : null; var n = h2 ? h2.parentElement.querySelector('p') : null; return n ? (n.textContent||'').trim().slice(0,50) : null; })(),
      sliderInThisPanel: !!slider,
      panelTextHead: (p ? p.innerText.slice(0, 130) : ''),
    };
  })()`, "more"), null, 1));
  process.exit(0);
})();