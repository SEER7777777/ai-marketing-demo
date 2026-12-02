// 验证 Hero 预算口径说明：空预算时出现，有预算时消失，且不影响 Hero 其它内容
const PORT = 9334;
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
  if (r.result?.exceptionDetails) { console.log(" !!", (r.result.exceptionDetails.exception?.description||"").slice(0,200)); return null; }
  return r.result?.result?.value;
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

const HERO = `(function(){
  var h=document.querySelector('section');
  var all=[].slice.call(document.querySelectorAll('section'));
  var hero=null;
  for (var i=0;i<all.length;i++){ if((all[i].textContent||'').indexOf('目标可行性')>=0){ hero=all[i]; break; } }
  if(!hero) return { found:false };
  var t=hero.innerText;
  return {
    found: true,
    hasCaveat: t.indexOf('月预算未填写')>=0,
    caveatText: (t.match(/月预算未填写[\\s\\S]{0,120}/)||[''])[0].replace(/\\s+/g,' ').slice(0,120),
    metrics: [].slice.call(hero.querySelectorAll('.text-2xl, .text-lg')).map(function(e){return (e.textContent||'').trim();}).slice(0,8),
    headline: (hero.querySelector('h2')||{textContent:''}).textContent.trim().slice(0,30),
    confidenceStillThere: t.indexOf('诊断可信度')>=0,
  };
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(8000);
  await ev(send, `localStorage.clear()`);
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(6000);

  console.log("=== 1. 默认（预算 20000）：不应出现说明 ===");
  console.log(JSON.stringify(await ev(send, HERO), null, 1));

  console.log("\n=== 2. 清空预算：说明应出现 ===");
  await ev(send, SET_BUDGET(""));
  await sleep(1300);
  console.log(JSON.stringify(await ev(send, HERO), null, 1));

  console.log("\n=== 3. 重新填 30000：说明应消失 ===");
  await ev(send, SET_BUDGET("30000"));
  await sleep(1300);
  console.log(JSON.stringify(await ev(send, HERO), null, 1));
  process.exit(0);
})();