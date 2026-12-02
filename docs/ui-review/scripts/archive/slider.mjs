// 验证预算滑块与表单数值是否互相打架（clamp 导致静默改值）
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
const SET_BUDGET = (v) => `(function(){
  var inputs = [].slice.call(document.querySelectorAll('input[type=number]'));
  var target = null;
  for (var i=0;i<inputs.length;i++){
    var wrap = inputs[i].closest('div') ? inputs[i].closest('div').parentElement : null;
    if (wrap && (wrap.textContent||'').indexOf('月抖音预算') >= 0) { target = inputs[i]; break; }
  }
  if (!target) return 'not found';
  var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
  setter.call(target, '${v}');
  target.dispatchEvent(new Event('input',{bubbles:true}));
  return 'set ${v}';
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);
  await ev(send, `localStorage.clear()`);
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(6000);

  console.log("=== 1. 把「月抖音预算」设成 80000（超出滑块上限 60000）===");
  console.log(" ", await ev(send, SET_BUDGET(80000), "set"));
  await sleep(1000);
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='预算';})[0]`);
  await sleep(1200);

  const state = await ev(send, `(function(){
    var cardValues = [].slice.call(document.querySelectorAll('.text-2xl')).map(function(e){ return (e.textContent||'').trim(); });
    var slider = document.querySelector('[data-slot="slider"]');
    var thumb = document.querySelector('[data-slot="slider-thumb"]');
    var tr = thumb ? thumb.getBoundingClientRect() : null;
    var track = document.querySelector('[data-slot="slider-track"]');
    var kr = track ? track.getBoundingClientRect() : null;
    return {
      metricCards: cardValues.slice(0,4),
      sliderAriaNow: slider ? slider.getAttribute('aria-valuenow') : null,
      thumbX: tr ? Math.round(tr.x) : null,
      trackLeft: kr ? Math.round(kr.x) : null,
      trackRight: kr ? Math.round(kr.x + kr.width) : null,
      thumbAtMax: (tr && kr) ? Math.abs((tr.x + tr.width/2) - (kr.x + kr.width)) < 6 : null,
    };
  })()`, "state");
  console.log(JSON.stringify(state, null, 1));

  console.log("\n=== 2. 拖一下滑块（点在一次 ~30% 的位置）→ 预算会被改成多少？===");
  const geo = await ev(send, `(function(){
    var track = document.querySelector('[data-slot="slider-track"]');
    var r = track.getBoundingClientRect();
    return { x0: Math.round(r.x), y: Math.round(r.y + r.height/2), w: Math.round(r.width) };
  })()`, "geo");
  console.log(" 轨道:", JSON.stringify(geo));
  const targetX = geo.x0 + Math.round(geo.w * 0.3);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: geo.x0 + 5, y: geo.y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: geo.x0 + 5, y: geo.y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(80);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: targetX, y: geo.y, button: "left", buttons: 1 });
  await sleep(80);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: targetX, y: geo.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(1200);

  const after = await ev(send, `(function(){
    var inputs = [].slice.call(document.querySelectorAll('input[type=number]'));
    var budgetInput = null;
    for (var i=0;i<inputs.length;i++){
      var wrap = inputs[i].closest('div') ? inputs[i].closest('div').parentElement : null;
      if (wrap && (wrap.textContent||'').indexOf('月抖音预算') >= 0) { budgetInput = inputs[i]; break; }
    }
    return {
      formBudgetValue: budgetInput ? budgetInput.value : null,
      metricCards: [].slice.call(document.querySelectorAll('.text-2xl')).map(function(e){return (e.textContent||'').trim();}).slice(0,4),
      liveStatsBudget: (document.body.innerText.match(/月预算\\s*¥?[\\d,]+/)||[''])[0],
    };
  })()`, "after");
  console.log(JSON.stringify(after, null, 1));

  console.log("\n=== 3. 预算留空时滑块显示什么 ===");
  await ev(send, SET_BUDGET(""), "clear");
  await sleep(1000);
  console.log(JSON.stringify(await ev(send, `(function(){
    var track = document.querySelector('[data-slot="slider-track"]');
    var thumb = document.querySelector('[data-slot="slider-thumb"]');
    var kr = track.getBoundingClientRect(), tr = thumb.getBoundingClientRect();
    return {
      metricCards: [].slice.call(document.querySelectorAll('.text-2xl')).map(function(e){return (e.textContent||'').trim();}).slice(0,4),
      thumbPos: Math.round(tr.x + tr.width/2 - kr.x) + '/' + Math.round(kr.width),
      formBudget: (function(){ var i=[].slice.call(document.querySelectorAll('input[type=number]')); for(var k=0;k<i.length;k++){ var w=i[k].closest('div')?i[k].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('月抖音预算')>=0) return i[k].value; } })()
    };
  })()`, "empty"), null, 1));
  process.exit(0);
})();