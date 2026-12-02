// 布局回归检查：改高之后有没有引入横向溢出 / 遮挡 / 断行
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
  if (r.result?.exceptionDetails) return null;
  return r.result?.result?.value;
}
const GEO = `(function(){
  var vw=window.innerWidth, vh=window.innerHeight;
  var over=[];
  var all=document.querySelectorAll('body *');
  for(var i=0;i<all.length;i++){
    var el=all[i], r=el.getBoundingClientRect();
    if(!r.width||!r.height)continue;
    if(r.right>vw+1){
      var cs=getComputedStyle(el);
      if(cs.overflowX==='auto'||cs.overflowX==='scroll')continue;
      over.push(el.tagName.toLowerCase()+' right='+Math.round(r.right)+' w='+Math.round(r.width)+' "'+(el.textContent||'').trim().slice(0,20)+'"');
    }
  }
  return {
    vw: vw, scrollW: document.documentElement.scrollWidth,
    hOverflow: document.documentElement.scrollWidth > vw+1,
    overflowCount: over.length, overflow: over.slice(0,6),
    pageH: document.documentElement.scrollHeight,
  };
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  for (const [w, h, m] of [[375,812,true],[390,844,true],[414,896,true],[768,1024,false],[1440,900,false]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: m });
    await send("Page.navigate", { url: "http://localhost:3000/" });
    await sleep(6000);
    const g = await ev(send, GEO);
    console.log(`${w}x${h}: 横向溢出=${g.hOverflow} scrollW=${g.scrollW} 溢出元素=${g.overflowCount} 页高=${g.pageH}`);
    for (const o of g.overflow) console.log("   ", o);
  }
  process.exit(0);
})();