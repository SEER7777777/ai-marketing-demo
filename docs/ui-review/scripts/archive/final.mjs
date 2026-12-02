// 终极判定：React 根容器在哪、是否有 props 绑定、SSR 与客户端是否一致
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
  if (r.result?.exceptionDetails) { console.log("  !! [" + label + "]", (r.result.exceptionDetails.exception?.description||"").slice(0,300)); return null; }
  return r.result?.result?.value;
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(9000);

  console.log("=== React 容器 / props 扫描 ===");
  console.log(JSON.stringify(await ev(send, `
    (function(){
      function keys(o){ try { return Object.getOwnPropertyNames(o).filter(function(k){ return k.indexOf('__react') === 0; }); } catch(e){ return ['ERR']; } }
      var res = { document: keys(document), body: keys(document.body), html: keys(document.documentElement) };
      var mainEl = document.querySelector('main');
      res.main = mainEl ? keys(mainEl) : 'no main';
      var firstDiv = document.body.firstElementChild;
      res.firstDiv = firstDiv ? { tag: firstDiv.tagName, keys: keys(firstDiv) } : null;
      // 找任意带 props 的元素
      var withProps = 0, sample = null;
      var all = document.querySelectorAll('*');
      for (var i=0;i<all.length;i++){
        var k = keys(all[i]);
        for (var j=0;j<k.length;j++){
          if (k[j].indexOf('__reactProps$') === 0) { withProps++; if(!sample) sample = {tag: all[i].tagName, cls:(all[i].className||'').toString().slice(0,40)}; break; }
        }
      }
      res.elementsWithProps = withProps;
      res.propsSample = sample;
      return res;
    })()
  `, "container"), null, 1));

  console.log("\n=== SSR 与当前 DOM 是否一致（hydration 会改 DOM 吗）===");
  const ssr = await fetch("http://127.0.0.1:3000/").then(r => r.text());
  const ssrHas = {
    heroText: ssr.includes("核销和客回头都算中上水平"),
    tabs: (ssr.match(/role="tab"/g) || []).length,
    storeName: ssr.includes("炭火·南山烤肉"),
    loadingFallback: ssr.includes("正在加载") || ssr.includes("Loading"),
  };
  const domNow = await ev(send, `(function(){
    return {
      heroText: document.body.innerText.includes('核销和客回头都算中上水平'),
      tabs: document.querySelectorAll('[role="tab"]').length,
      storeName: document.body.innerText.includes('炭火·南山烤肉'),
      rootClass: document.body.firstElementChild ? document.body.firstElementChild.className : null,
    };
  })()`, "dom");
  console.log(" SSR:", JSON.stringify(ssrHas));
  console.log(" DOM:", JSON.stringify(domNow));

  console.log("\n=== 事件监听器是否挂在元素上（React 17+ 挂在根容器）===");
  console.log(JSON.stringify(await ev(send, `(function(){
    var root = document.body.firstElementChild;
    var res = { canInspect: typeof getEventListeners === 'function' };
    if (res.canInspect) {
      res.onRoot = Object.keys(getEventListeners(root) || {});
      res.onDocument = Object.keys(getEventListeners(document) || {});
      res.onBody = Object.keys(getEventListeners(document.body) || {});
    }
    return res;
  })()`, "listeners"), null, 1));

  console.log("\n=== 模拟一次真实用户点击（键盘 Enter 激活） ===");
  const tabRect = await ev(send, `(function(){
    var t = document.querySelector('[role="tab"]');
    var r = t.getBoundingClientRect();
    t.focus();
    return { x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2), focused: document.activeElement === t, tabindex: t.tabIndex };
  })()`, "focus");
  console.log(" tab:", JSON.stringify(tabRect));
  if (tabRect) {
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: tabRect.x, y: tabRect.y, button: "left", buttons: 1, clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: tabRect.x, y: tabRect.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(900);
    console.log(" 点击后 aria-selected:", JSON.stringify(await ev(send, `[...document.querySelectorAll('[role="tab"]')].map(t => (t.textContent||'').trim()+'='+t.getAttribute('aria-selected'))`, "after")));
  }
  process.exit(0);
})();