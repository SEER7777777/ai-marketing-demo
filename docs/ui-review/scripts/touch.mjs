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
(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(8000);
  for (const t of ["诊断","行动","预算","问 AI","更多"]) {
    await send("Runtime.evaluate", { expression: `[].slice.call(document.querySelectorAll('[role="tab"]')).filter(function(e){return (e.textContent||'').trim()==='${t}';})[0].click()` });
    await sleep(900);
    const r = await send("Runtime.evaluate", {
      expression: `(function(){
        var small=[], nodes=document.querySelectorAll('button,a[href],input:not([type=hidden]),select,summary,[role="tab"],[role="checkbox"]');
        for(var i=0;i<nodes.length;i++){
          var n=nodes[i],b=n.getBoundingClientRect();
          if(!b.width||!b.height)continue;
          if(b.height<44||b.width<44){
            small.push(n.tagName.toLowerCase()+' '+(Math.round(b.width))+'x'+(Math.round(b.height))+' "'+(n.textContent||n.getAttribute('aria-label')||'').trim().slice(0,22)+'"');
          }
        }
        return { count:small.length, list:small };
      })()`,
      returnByValue: true,
    });
    const v = r.result?.result?.value;
    console.log(`[${t}] 小目标 ${v.count} 个`);
    const seen = new Set();
    for (const x of v.list) { const k = x.replace(/\d+x\d+/, ''); if (!seen.has(k)) { seen.add(k); console.log('   ' + x); } }
  }
  process.exit(0);
})();