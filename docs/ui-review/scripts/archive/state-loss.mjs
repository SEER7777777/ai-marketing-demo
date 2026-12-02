// 验证：Tab 切换后勾选状态是否丢失；预算输入是否被滑块静默改写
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
const TAB = (n) => `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='${n}';})[0]`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);
  await ev(send, `localStorage.clear()`);
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(6000);

  console.log("=== 1. 行动清单勾选 → 切走再切回，勾还在吗 ===");
  await clickSel(send, TAB("行动"));
  await sleep(1000);
  const beforeCheck = await ev(send, `(function(){ var p=document.querySelector('[role="tabpanel"]'); var c=p?p.querySelector('[role="checkbox"]'):null; return { found: !!c, checked: c?c.getAttribute('aria-checked'):null, hint: (p?p.innerText.match(/已勾选\\s*\\d+\\s*\\/\\s*\\d+/):null)||[''] }[0] ? null : { found: !!c, checked: c?c.getAttribute('aria-checked'):null, hint: (p.innerText.match(/已勾选[^\\n]*/)||[''])[0] }; })()`, "pre");
  console.log(" 勾选前:", JSON.stringify(beforeCheck));
  await clickSel(send, `document.querySelector('[role="tabpanel"] [role="checkbox"]')`);
  await sleep(800);
  const afterCheck = await ev(send, `(function(){ var p=document.querySelector('[role="tabpanel"]'); var c=p.querySelector('[role="checkbox"]'); return { checked: c.getAttribute('aria-checked'), hint: (p.innerText.match(/已勾选[^\\n]*/)||[''])[0] }; })()`, "post");
  console.log(" 勾选后:", JSON.stringify(afterCheck));

  await clickSel(send, TAB("预算"));
  await sleep(900);
  await clickSel(send, TAB("行动"));
  await sleep(1000);
  const afterReturn = await ev(send, `(function(){ var p=document.querySelector('[role="tabpanel"]'); var c=p?p.querySelector('[role="checkbox"]'):null; return { checked: c?c.getAttribute('aria-checked'):null, hint: (p.innerText.match(/已勾选[^\\n]*/)||[''])[0] }; })()`, "ret");
  console.log(" 切走再切回:", JSON.stringify(afterReturn));

  console.log("\n=== 2. 预算输入超范围/异常值的行为 ===");
  for (const v of ["3000", "80000", "-500", "abc"]) {
    const r = await ev(send, `(function(){
      var inputs = [].slice.call(document.querySelectorAll('input[type=number]'));
      var t = null;
      for (var i=0;i<inputs.length;i++){ var w = inputs[i].closest('div') ? inputs[i].closest('div').parentElement : null; if (w && (w.textContent||'').indexOf('月抖音预算')>=0) { t = inputs[i]; break; } }
      if (!t) return 'no input';
      var s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      s.call(t, ${JSON.stringify(String(v))});
      t.dispatchEvent(new Event('input',{bubbles:true}));
      return 'ok';
    })()`, "set" + v);
    await sleep(700);
    const shown = await ev(send, `(function(){
      var inputs = [].slice.call(document.querySelectorAll('input[type=number]'));
      var t = null;
      for (var i=0;i<inputs.length;i++){ var w = inputs[i].closest('div') ? inputs[i].closest('div').parentElement : null; if (w && (w.textContent||'').indexOf('月抖音预算')>=0) { t = inputs[i]; break; } }
      var stat = (document.body.innerText.match(/月预算\\s*[¥\\d,]+|月预算未填/g)||[''])[0];
      return { inputValue: t ? t.value : null, shownInStats: stat, hasValidationMsg: document.querySelectorAll('[aria-invalid="true"]').length };
    })()`, "read" + v);
    console.log(` 输入 "${v}" ->`, JSON.stringify(shown));
  }

  console.log("\n=== 3. 预算 Tab：滑块范围 vs 表单值 ===");
  await clickSel(send, TAB("预算"));
  await sleep(1000);
  console.log(JSON.stringify(await ev(send, `(function(){
    var names = [].slice.call(document.querySelectorAll('.text-2xl')).map(function(e){return (e.textContent||'').trim();});
    var labels = [].slice.call(document.querySelectorAll('[role="tabpanel"] .text-xs')).map(function(e){return (e.textContent||'').trim();}).filter(function(t){return t.indexOf('¥')===0;});
    return { bigNumbers: names.slice(0,3), rangeLabels: labels.slice(0,4), budgetInputNow: (function(){ var i=[].slice.call(document.querySelectorAll('input[type=number]')); for(var k=0;k<i.length;k++){ var w=i[k].closest('div')?i[k].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('月抖音预算')>=0) return i[k].value; } })() };
  })()`, "slider"), null, 1));
  process.exit(0);
})();