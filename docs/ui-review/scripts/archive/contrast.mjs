// 精确对比度 + 状态巡检（用 canvas 取色，兼容 oklch/color() 等任意 CSS 颜色语法）
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;

async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  return { send };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CONTRAST = `
(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  const toRgb = (css) => {
    if (cache.has(css)) return cache.get(css);
    let out = null;
    try {
      ctx.clearRect(0,0,1,1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0,0,1,1);
      const d = ctx.getImageData(0,0,1,1).data;
      out = [d[0], d[1], d[2], d[3] / 255];
    } catch (e) { out = null; }
    cache.set(css, out);
    return out;
  };
  const lum = ([r,g,b]) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126*f(r) + 0.7152*f(g) + 0.0722*f(b);
  };
  const ratio = (a,b) => {
    const l1 = lum(a), l2 = lum(b);
    return +(((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)).toFixed(2));
  };
  // 逐层合成半透明背景，拿到真实最终底色
  const bgOf = (el) => {
    const stack = [];
    let n = el;
    while (n && n !== document.documentElement.parentNode) {
      const cs = getComputedStyle(n);
      const c = toRgb(cs.backgroundColor);
      if (c && c[3] > 0) {
        stack.push(c);
        if (c[3] >= 0.999) break;
      }
      n = n.parentElement;
    }
    let base = [255,255,255];
    for (let i = stack.length - 1; i >= 0; i--) {
      const [r,g,b,a] = stack[i];
      base = [
        Math.round(r*a + base[0]*(1-a)),
        Math.round(g*a + base[1]*(1-a)),
        Math.round(b*a + base[2]*(1-a)),
      ];
    }
    return base;
  };

  const groups = new Map();
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const fg = toRgb(cs.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const fgOpaque = [
      Math.round(fg[0]*fg[3] + bg[0]*(1-fg[3])),
      Math.round(fg[1]*fg[3] + bg[1]*(1-fg[3])),
      Math.round(fg[2]*fg[3] + bg[2]*(1-fg[3])),
    ];
    const rt = ratio(fgOpaque, bg);
    const px = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const need = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
    if (rt < need) {
      const key = cs.color + '|' + px + '|' + bg.join(',');
      const text = (el.textContent || '').trim().slice(0, 36);
      const g = groups.get(key);
      if (g) { g.count++; }
      else groups.set(key, { text, color: cs.color, bg: 'rgb(' + bg.join(',') + ')', px, ratio: rt, need, count: 1, cls: (el.className||'').toString().slice(0,70) });
    }
  }
  const list = [...groups.values()].sort((a,b) => a.ratio - b.ratio);
  return { total: list.reduce((s,g)=>s+g.count,0), unique: list.length, worst: list.slice(0, 18) };
})()
`;

async function evalJson(send, expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: JSON.stringify(r.result.exceptionDetails).slice(0, 500) };
  return r.result?.result?.value;
}

(async () => {
  const [w, h, mobile] = [Number(process.argv[2] || 1440), Number(process.argv[3] || 900), process.argv[4] === "1"];
  const { send } = await openPage();
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(4500);

  const tabs = ["诊断", "行动", "预算", "问 AI", "更多"];
  for (const t of tabs) {
    const clicked = await evalJson(send, `
      (() => {
        const el = [...document.querySelectorAll('[role="tab"]')].find(e => (e.textContent||'').trim() === ${JSON.stringify(t)});
        if (!el) return 'not found';
        el.click();
        return 'ok';
      })()
    `);
    if (clicked !== "ok") { console.log("== TAB", t, "->", clicked); continue; }
    await sleep(1200);
    const c = await evalJson(send, CONTRAST);
    console.log(`\n===== TAB: ${t} =====`);
    if (c.error) { console.log(c.error); continue; }
    console.log(`低对比度文本节点 ${c.total} 个 / ${c.unique} 组`);
    for (const g of c.worst) console.log(`  ${g.ratio}:1 (需${g.need}) ${g.px}px x${g.count} "${g.text}" ${g.color} on ${g.bg}`);
  }

  // 手机端：Tab 栏与按钮是否被裁 / 是否过小
  const geo = await evalJson(send, `
    (() => {
      const out = { tabs: null, buttons: [] };
      const list = document.querySelector('[role="tablist"]');
      if (list) {
        const r = list.getBoundingClientRect();
        out.tabs = { listW: Math.round(r.width), listRight: Math.round(r.right), vw: window.innerWidth,
          items: [...list.querySelectorAll('[role="tab"]')].map(e => {
            const b = e.getBoundingClientRect();
            return { t: (e.textContent||'').trim(), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right) };
          }) };
      }
      for (const b of document.querySelectorAll('button')) {
        const r = b.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const txt = (b.textContent||'').trim().slice(0, 18);
        if (r.height < 44 || r.width < 44) out.buttons.push({ txt, w: Math.round(r.width), h: Math.round(r.height) });
      }
      out.smallCount = out.buttons.length;
      out.buttons = out.buttons.slice(0, 14);
      return out;
    })()
  `);
  console.log("\n===== 几何巡检 =====");
  console.log(JSON.stringify(geo, null, 2));
  process.exit(0);
})();