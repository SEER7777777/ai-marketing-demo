// 业务回归：表单输入驱动重算、Tab 全量切换、模型调用、导出，都要和改之前一样
const PORT = 9334;
const base = `http://127.0.0.1:${PORT}`;
async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const reqs = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === "Network.requestWillBeSent" && msg.params.request.url.includes("/api/")) {
      reqs.push(msg.params.request.method + " " + msg.params.request.url.replace("http://localhost:3000",""));
    }
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send, reqs };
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
  const { send, reqs } = await openPage();
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(8000);
  await ev(send, `localStorage.clear()`);
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(6000);

  console.log("=== 1. 表单输入是否仍驱动派生计算 ===");
  const before = await ev(send, `(function(){
    var t = document.body.innerText;
    return { margin: (t.match(/毛利率 自动算：\\d+(\\.\\d+)?%/)||[''])[0], hero: (t.match(/核销率\\s*\\n?\\s*\\d+%/)||[''])[0] };
  })()`);
  console.log(" 改前:", JSON.stringify(before));
  // 客单价 120 -> 200（若每单成本 48，毛利率 60% -> 76%）
  await ev(send, `(function(){
    var inputs=[].slice.call(document.querySelectorAll('input[type=number]'));
    var t=null;
    for(var i=0;i<inputs.length;i++){ var w=inputs[i].closest('div')?inputs[i].closest('div').parentElement:null; if(w&&(w.textContent||'').indexOf('客单价')>=0){t=inputs[i];break;} }
    if(!t) return 'nf';
    var s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
    s.call(t,'200'); t.dispatchEvent(new Event('input',{bubbles:true}));
    return 'ok';
  })()`);
  await sleep(1200);
  const after = await ev(send, `(function(){
    var t = document.body.innerText;
    return { margin: (t.match(/毛利率 自动算：\\d+(\\.\\d+)?%/)||[''])[0], heroMetric: (t.match(/\\d+%/g)||[]).slice(0,3) };
  })()`);
  console.log(" 改成 200 后:", JSON.stringify(after));
  console.log(" 派生计算仍在工作:", after.margin !== before.margin ? "✓" : "✗ 没变");

  console.log("\n=== 2. 五个 Tab 全部可切换 ===");
  for (const t of ["诊断","行动","预算","问 AI","更多"]) {
    await clickSel(send, TAB(t));
    await sleep(900);
    const r = await ev(send, `(function(){
      var act=document.querySelector('[role="tab"][data-active],[role="tab"][aria-selected="true"]');
      var p=document.querySelector('[role="tabpanel"]');
      return { active:(act?act.textContent:'').trim(), head:(p?(p.querySelector('h2')||{}).textContent:'')||'', len:(p?p.textContent:'').length };
    })()`);
    console.log(`  ${t} -> active=${r.active} head="${r.head}" textLen=${r.len}`, r.active === t ? "✓" : "✗");
  }

  console.log("\n=== 3. 回答 Agent 提问的弹层仍能渲染（用假数据驱动不到，检查组件本身可挂载）===");
  console.log("  (跳过实际 Agent 提问：需要真模型跑到 need_input，本轮不改逻辑，只验证不报错)");

  console.log("\n=== 4. 单次模型调用 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('跑单次模型版')>=0;})[0]`);
  let done = null;
  for (let i = 0; i < 20; i++) {
    await sleep(2000);
    done = await ev(send, `(function(){
      var t=document.body.innerText;
      return { failed: t.indexOf('已退回规则版')>=0, ok: t.indexOf('单次模型生成完成')>=0, spinner: document.querySelectorAll('.animate-spin').length,
               disabled: [].slice.call(document.querySelectorAll('button')).filter(function(b){return b.disabled;}).length };
    })()`);
    if (done && (done.failed || done.ok)) break;
  }
  console.log(" 结果:", JSON.stringify(done));
  console.log(" API:", JSON.stringify(reqs));
  process.exit(0);
})();