// 精确确认：表单预算超滑块范围时，预算 Tab 内的显示是否自相矛盾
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
  var inputs=[].slice.call(document.querySelectorAll('input[type=number]')); var t=null;
  for (var i=0;i<inputs.length;i++){ var w=inputs[i].closest('div')?inputs[i].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('月抖音预算')>=0){t=inputs[i];break;} }
  if(!t) return 'nf';
  var s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
  s.call(t, ${JSON.stringify(String(v))});
  t.dispatchEvent(new Event('input',{bubbles:true}));
  return 'ok';
})()`;

const READ_BUDGET = `(function(){
  var panel = document.querySelector('[role="tabpanel"]');
  if (!panel) return 'no panel';
  var cards = [].slice.call(panel.querySelectorAll('.text-2xl')).map(function(e){ return (e.textContent||'').trim(); });
  var cardLabels = [].slice.call(panel.querySelectorAll('.text-xs')).map(function(e){ return (e.textContent||'').trim(); });
  var track = panel.querySelector('[data-slot="slider-track"]');
  var thumb = panel.querySelector('[data-slot="slider-thumb"]');
  var pos = null;
  if (track && thumb) {
    var kr = track.getBoundingClientRect(), tr = thumb.getBoundingClientRect();
    pos = { thumbCenterFromTrackStart: Math.round(tr.x + tr.width/2 - kr.x), trackWidth: Math.round(kr.width),
            atMax: Math.abs(tr.right - kr.right) < 2, atMin: Math.abs(tr.left - kr.left) < 2 };
  }
  var formBudget = (function(){ var i=[].slice.call(document.querySelectorAll('input[type=number]')); for(var k=0;k<i.length;k++){ var w=i[k].closest('div')?i[k].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('月抖音预算')>=0) return i[k].value; } })();
  return { cardValues: cards, sliderPos: pos, formBudget: formBudget, panelHead: (panel.innerText||'').slice(0, 60) };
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

  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='预算';})[0]`);
  await sleep(1200);

  for (const v of ["20000", "80000", "3000", ""]) {
    await ev(send, SET_BUDGET(v), "set");
    await sleep(900);
    console.log(`预算表单 = ${JSON.stringify(v)}`);
    console.log("  ", JSON.stringify(await ev(send, READ_BUDGET, "read"), null, 0));
    console.log("");
  }
  process.exit(0);
})();