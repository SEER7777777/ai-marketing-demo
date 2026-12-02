// 检查「跑单次模型版」的加载态/错误态，以及问 AI 面板
const PORT = 9333;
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

(async () => {
  const { send, reqs } = await openPage();
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(7000);

  console.log("=== 1. 点「跑单次模型版」→ 加载态 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('跑单次模型版')>=0;})[0]`);
  await sleep(900);
  console.log(" 加载中:", JSON.stringify(await ev(send, `(function(){
    return {
      spinner: document.querySelectorAll('.animate-spin').length,
      statusText: (document.body.innerText.match(/(Agent 正在|单次模型生成|已退回规则版)[^\\n]{0,60}/)||[''])[0],
      buttonsDisabled: [].slice.call(document.querySelectorAll('button')).filter(function(b){return b.disabled;}).length,
      ariaBusy: document.querySelectorAll('[aria-busy="true"]').length,
      liveRegion: document.querySelectorAll('[aria-live]').length,
    };
  })()`, "loading"), null, 0));

  // 等结果
  for (let i = 0; i < 20; i++) {
    await sleep(2000);
    const done = await ev(send, `(function(){
      var t = document.body.innerText;
      return { failed: t.indexOf('已退回规则版') >= 0, ok: t.indexOf('单次模型生成完成') >= 0, spinner: document.querySelectorAll('.animate-spin').length };
    })()`, "poll");
    if (done && (done.failed || done.ok)) {
      console.log(` (${(i+1)*2}s 后) 结果:`, JSON.stringify(done));
      break;
    }
    if (i === 19) console.log(" 超时未完成，仍在 loading:", JSON.stringify(done));
  }
  console.log(" API 请求:", JSON.stringify(reqs));
  console.log(" 最终提示:", await ev(send, `(function(){
    var t = document.body.innerText;
    var m = t.match(/(已退回规则版。原因：[^\\n]{0,120}|单次模型生成完成[^\\n]{0,60})/);
    return m ? m[0] : '(未找到)';
  })()`, "final"));

  console.log("\n=== 2. 问 AI 面板交互 ===");
  await clickSel(send, `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='问 AI';})[0]`);
  await sleep(1000);
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').trim()==='能保证我三个月回本吗？';})[0]`);
  await sleep(800);
  console.log(JSON.stringify(await ev(send, `(function(){
    var panel = document.querySelector('[role="tabpanel"]');
    return {
      text: (panel ? panel.innerText : '').slice(0, 400),
      inputHasLabel: (function(){ var i = panel ? panel.querySelector('input') : null; if (!i) return null; return !!(i.getAttribute('aria-label') || i.getAttribute('aria-labelledby') || (i.id && document.querySelector('label[for="'+i.id+'"]'))); })(),
      verdictRole: panel ? !!panel.querySelector('[role="status"],[role="alert"],[aria-live]') : null,
    };
  })()`, "ask"), null, 1));
  process.exit(0);
})();