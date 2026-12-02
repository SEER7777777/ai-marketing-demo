// 验收本轮改动：无障碍 / 对比度 / 触摸目标 / Tab 状态保持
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

const CONTRAST = `
(function(){
  var cv=document.createElement('canvas');cv.width=cv.height=1;
  var ctx=cv.getContext('2d',{willReadFrequently:true});
  var cache=new Map();
  function toRgb(css){ if(cache.has(css))return cache.get(css); var o=null;
    try{ctx.clearRect(0,0,1,1);ctx.fillStyle='#000';ctx.fillStyle=css;ctx.fillRect(0,0,1,1);
      var d=ctx.getImageData(0,0,1,1).data;o=[d[0],d[1],d[2],d[3]/255];}catch(e){o=null;}
    cache.set(css,o);return o;}
  function lum(c){var f=function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]);}
  function ratio(a,b){var l1=lum(a),l2=lum(b);return +(((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)).toFixed(2));}
  function bgOf(el){var stack=[],n=el;
    while(n&&n!==document.documentElement.parentNode){var cs=getComputedStyle(n);var c=toRgb(cs.backgroundColor);
      if(c&&c[3]>0){stack.push(c);if(c[3]>=0.999)break;}n=n.parentElement;}
    var base=[255,255,255];
    for(var i=stack.length-1;i>=0;i--){var s=stack[i];
      base=[Math.round(s[0]*s[3]+base[0]*(1-s[3])),Math.round(s[1]*s[3]+base[1]*(1-s[3])),Math.round(s[2]*s[3]+base[2]*(1-s[3]))];}
    return base;}
  var groups=new Map();
  var all=document.querySelectorAll('body *');
  for(var i=0;i<all.length;i++){
    var el=all[i];
    var hasText=false;
    for(var k=0;k<el.childNodes.length;k++){var nd=el.childNodes[k];if(nd.nodeType===3&&nd.textContent.trim().length>1){hasText=true;break;}}
    if(!hasText)continue;
    var r=el.getBoundingClientRect(); if(!r.width||!r.height)continue;
    var cs=getComputedStyle(el); if(cs.visibility==='hidden'||cs.display==='none')continue;
    var fg=toRgb(cs.color); if(!fg)continue;
    var bg=bgOf(el);
    var fgO=[Math.round(fg[0]*fg[3]+bg[0]*(1-fg[3])),Math.round(fg[1]*fg[3]+bg[1]*(1-fg[3])),Math.round(fg[2]*fg[3]+bg[2]*(1-fg[3]))];
    var rt=ratio(fgO,bg);
    var px=parseFloat(cs.fontSize), bold=parseInt(cs.fontWeight,10)>=700;
    var need=(px>=24||(px>=18.66&&bold))?3:4.5;
    if(rt<need){
      var key=cs.color+'|'+px+'|'+bg.join(',');
      var txt=(el.textContent||'').trim().slice(0,34);
      var g=groups.get(key);
      if(g)g.count++; else groups.set(key,{text:txt,ratio:rt,px:px,need:need,color:cs.color,bg:'rgb('+bg.join(',')+')',count:1});
    }
  }
  var list=Array.from(groups.values()).sort(function(a,b){return a.ratio-b.ratio;});
  return { total:list.reduce(function(s,g){return s+g.count;},0), unique:list.length, worst:list.slice(0,12) };
})()`;

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  await sleep(8000);

  console.log("########## 1. 表单无障碍（原 S1）##########");
  const a11y = await ev(send, `(function(){
    var out=[];
    var nodes=document.querySelectorAll('input,select,textarea');
    for(var i=0;i<nodes.length;i++){
      var el=nodes[i], id=el.id;
      var lab = id ? document.querySelector('label[for="'+CSS.escape(id)+'"]') : null;
      var wrap = el.closest('label');
      var desc = el.getAttribute('aria-describedby');
      var descText = desc ? (document.getElementById(desc)||{}).textContent : null;
      out.push({
        tag: el.tagName.toLowerCase(),
        hasId: !!id,
        labelText: (lab?lab.textContent:wrap?wrap.textContent:'').trim().slice(0,14) || null,
        accessibleName: !!(lab||wrap||el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')),
        describedBy: descText || null,
        inputMode: el.getAttribute('inputmode') || null,
      });
    }
    return { total:out.length, unlabeled:out.filter(function(x){return !x.accessibleName;}).length, sample:out.slice(0,6), inputsWithoutInputmode: out.filter(function(x){return x.tag==='input' && !x.inputMode;}).length };
  })()`, "a11y");
  console.log(JSON.stringify(a11y, null, 1));

  console.log("\n########## 2. 复选框无障碍名 ##########");
  await clickSel(send, TAB("行动"));
  await sleep(1200);
  console.log(JSON.stringify(await ev(send, `(function(){
    var cbs=[].slice.call(document.querySelectorAll('[role="checkbox"]'));
    return { count:cbs.length, withName:cbs.filter(function(c){return !!(c.getAttribute('aria-label')||c.getAttribute('aria-labelledby'));}).length,
             sample: cbs[0] ? cbs[0].getAttribute('aria-label') : null };
  })()`, "cb"), null, 1));

  console.log("\n########## 3. Tab 状态保持（原 S3）##########");
  const before = await ev(send, `(function(){ var p=document.querySelector('[role="tabpanel"]'); var c=p.querySelector('[role="checkbox"]'); return { checked:c.getAttribute('aria-checked'), hint:(p.innerText.match(/已勾选[^\\n]*/)||[''])[0] }; })()`, "b");
  console.log(" 初始:", JSON.stringify(before));
  await clickSel(send, `document.querySelector('[role="tabpanel"] [role="checkbox"]')`);
  await sleep(800);
  const afterClick = await ev(send, `(function(){ var p=document.querySelector('[role="tabpanel"]'); var c=p.querySelector('[role="checkbox"]'); return { checked:c.getAttribute('aria-checked'), hint:(p.innerText.match(/已勾选[^\\n]*/)||[''])[0] }; })()`, "a");
  console.log(" 勾选后:", JSON.stringify(afterClick));
  await clickSel(send, TAB("预算")); await sleep(900);
  await clickSel(send, TAB("行动")); await sleep(1000);
  const afterReturn = await ev(send, `(function(){ var p=document.querySelector('[role="tabpanel"]'); var c=p.querySelector('[role="checkbox"]'); return { checked:c.getAttribute('aria-checked'), hint:(p.innerText.match(/已勾选[^\\n]*/)||[''])[0] }; })()`, "r");
  console.log(" 切走再切回:", JSON.stringify(afterReturn), afterReturn && afterReturn.checked === "true" ? "✓ 保持住了" : "✗ 仍丢失");

  console.log("\n########## 4. 各 Tab 对比度 ##########");
  for (const t of ["诊断","行动","预算","问 AI","更多"]) {
    await clickSel(send, TAB(t));
    await sleep(1000);
    const c = await ev(send, CONTRAST, "c-" + t);
    console.log(` [${t}] 不达标 ${c.total} 个 / ${c.unique} 组`);
    for (const g of c.worst) console.log(`    ${g.ratio}:1 (需${g.need}) ${g.px}px x${g.count} "${g.text}" ${g.color} on ${g.bg}`);
  }

  console.log("\n########## 5. 触摸目标（44px）##########");
  console.log(JSON.stringify(await ev(send, `(function(){
    var small=[], nodes=document.querySelectorAll('button,a[href],input:not([type=hidden]),select,summary,[role="tab"],[role="checkbox"]');
    for(var i=0;i<nodes.length;i++){
      var n=nodes[i],b=n.getBoundingClientRect();
      if(!b.width||!b.height)continue;
      if(b.height<44||b.width<44){
        small.push({tag:n.tagName.toLowerCase(),txt:(n.textContent||n.getAttribute('aria-label')||'').trim().slice(0,20),w:Math.round(b.width),h:Math.round(b.height)});
      }
    }
    return { count:small.length, worst:small.slice(0,12) };
  })()`, "touch"), null, 1));

  console.log("\n########## 6. 文案修复（原 M1）##########");
  await clickSel(send, TAB("更多"));
  await sleep(1000);
  const more = await ev(send, `(function(){
    var p=document.querySelector('[role="tabpanel"]');
    var h=p.querySelector('h2');
    return { hint: h ? (h.parentElement.querySelector('p')||{}).textContent : null, hasSliderInPanel: !!p.querySelector('[data-slot="slider"]') };
  })()`, "more");
  console.log(" 评分卡 hint:", JSON.stringify(more.hint));
  console.log(" 面板内有滑块:", more.hasSliderInPanel);

  console.log("\n########## 7. 单次模型版加载文案 ##########");
  await clickSel(send, `[].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('跑单次模型版')>=0;})[0]`);
  await sleep(1200);
  const loadingText = await ev(send, `(function(){
    var t=document.body.innerText;
    var m=t.match(/(正在生成诊断[^\\n]{0,40}|Agent 正在查行业基准[^\\n]{0,30})/);
    return { text: m?m[0]:'(未捕获)', roleStatus: document.querySelectorAll('[role="status"]').length, ariaLive: document.querySelectorAll('[aria-live]').length };
  })()`, "loading");
  console.log(JSON.stringify(loadingText, null, 1));
  process.exit(0);
})();