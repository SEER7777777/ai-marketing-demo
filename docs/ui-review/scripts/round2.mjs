// 第二轮验收：预算空状态 / 标题层级 / tablist 标签 / 等待计时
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
  if (r.result?.exceptionDetails) { console.log(" !![" + label + "]", (r.result.exceptionDetails.exception?.description||"").slice(0,300)); return null; }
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
const TAB = (n) => `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='${n}';})[0]`;
const SET_BUDGET = (v) => `(function(){
  var inputs=[].slice.call(document.querySelectorAll('input[type=number]')); var t=null;
  for (var i=0;i<inputs.length;i++){ var w=inputs[i].closest('div')?inputs[i].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('月抖音预算')>=0){t=inputs[i];break;} }
  if(!t) return 'nf';
  var s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
  s.call(t, ${JSON.stringify(String(v))});
  t.dispatchEvent(new Event('input',{bubbles:true}));
  return 'ok';
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  await sleep(8000);
  await ev(send, `localStorage.clear()`);
  await send("Page.navigate", { url: URL });
  await sleep(6000);

  console.log("=== 1. 标题层级 ===");
  console.log(JSON.stringify(await ev(send, `(function(){
    return [].slice.call(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map(function(h){
      return h.tagName + ' | ' + (h.textContent||'').trim().slice(0,26);
    });
  })()`, "headings"), null, 1));

  console.log("\n=== 2. tablist 无障碍名 ===");
  console.log(JSON.stringify(await ev(send, `(function(){
    var l=document.querySelector('[role="tablist"]');
    return { ariaLabel: l?l.getAttribute('aria-label'):null };
  })()`, "tablist")));

  console.log("\n=== 3. 预算有值时：分配与区间都在（确保没改坏）===");
  await clickSel(send, TAB("预算"));
  await sleep(1200);
  console.log(JSON.stringify(await ev(send, `(function(){
    var p=document.querySelector('[role="tabpanel"]');
    var t=p.innerText;
    return {
      hasAllocations: t.indexOf('短视频自运营')>=0,
      hasExpectedOutput: t.indexOf('按这个分法，预期产出')>=0,
      hasGoalCompare: t.indexOf('与目标的对照')>=0,
      metricCards: [].slice.call(p.querySelectorAll('.text-2xl')).map(function(e){return (e.textContent||'').trim();}).slice(0,3),
      allocationCount: [].slice.call(p.querySelectorAll('li')).length,
    };
  })()`, "filled"), null, 1));

  console.log("\n=== 4. 预算清空后：空状态生效，误导数字消失 ===");
  await ev(send, SET_BUDGET(""), "clear");
  await sleep(1200);
  console.log(JSON.stringify(await ev(send, `(function(){
    var p=document.querySelector('[role="tabpanel"]');
    var t=p.innerText;
    return {
      cards: [].slice.call(p.querySelectorAll('.text-2xl')).map(function(e){return (e.textContent||'').trim();}),
      emptyStateShown: t.indexOf('月预算还没填')>=0,
      hasAllocations: t.indexOf('短视频自运营')>=0,
      hasExpectedOutput: t.indexOf('按这个分法，预期产出')>=0,
      stillHasZeroRanges: t.indexOf('¥0 ~ ¥0')>=0,
      mentionsWhereToFill: t.indexOf('④ 预算与目标')>=0,
      sliderStillThere: !!p.querySelector('[data-slot="slider"]'),
    };
  })()`, "empty"), null, 1));

  console.log("\n=== 5. 从空状态拖动滑块，分配应重新出现 ===");
  const geo = await ev(send, `(function(){
    var p=document.querySelector('[role="tabpanel"]');
    var track=p.querySelector('[data-slot="slider-track"]');
    var r=track.getBoundingClientRect();
    return { x0:Math.round(r.x), y:Math.round(r.y+r.height/2), w:Math.round(r.width) };
  })()`, "geo");
  const tx = geo.x0 + Math.round(geo.w * 0.4);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: geo.x0 + 4, y: geo.y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: geo.x0 + 4, y: geo.y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(80);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: tx, y: geo.y, button: "left", buttons: 1 });
  await sleep(80);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: tx, y: geo.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(1300);
  console.log(JSON.stringify(await ev(send, `(function(){
    var p=document.querySelector('[role="tabpanel"]');
    var t=p.innerText;
    var budget=(function(){ var i=[].slice.call(document.querySelectorAll('input[type=number]')); for(var k=0;k<i.length;k++){ var w=i[k].closest('div')?i[k].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('月抖音预算')>=0) return i[k].value; } })();
    return {
      formBudget: budget,
      cards: [].slice.call(p.querySelectorAll('.text-2xl')).map(function(e){return (e.textContent||'').trim();}).slice(0,2),
      emptyStateGone: t.indexOf('月预算还没填')<0,
      allocationsBack: t.indexOf('短视频自运营')>=0,
      expectedOutputBack: t.indexOf('按这个分法，预期产出')>=0,
    };
  })()`, "afterDrag"), null, 1));

  console.log("\n=== 6. 等待计时器 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('跑单次模型版')>=0;})[0]`);
  await sleep(5000);
  console.log(JSON.stringify(await ev(send, `(function(){
    var m=document.body.innerText.match(/已等待 \\d+ 秒/);
    return { shown: m?m[0]:'(尚未出现)', statusRole: document.querySelectorAll('[role="status"]').length };
  })()`, "timer"), null, 1));
  process.exit(0);
})();