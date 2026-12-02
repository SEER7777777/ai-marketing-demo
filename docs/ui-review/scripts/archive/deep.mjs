// 深挖：Tab 切换是否真的生效、对话框语义、键盘焦点、深色模式可达性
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
async function ev(send, expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __err: JSON.stringify(r.result.exceptionDetails).slice(0, 400) };
  return r.result?.result?.value;
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(4500);

  console.log("=== 1. Tab 切换验证（每次记录面板标题） ===");
  for (const t of ["诊断", "行动", "预算", "问 AI", "更多"]) {
    const r = await ev(send, `(() => {
      const el = [...document.querySelectorAll('[role="tab"]')].find(e => (e.textContent||'').trim() === ${JSON.stringify(t)});
      if (!el) return 'no tab';
      el.click();
      return 'clicked';
    })()`);
    await sleep(900);
    const panel = await ev(send, `(() => {
      const p = [...document.querySelectorAll('[role="tabpanel"]')].filter(e => e.offsetParent !== null || e.getBoundingClientRect().height > 0);
      return { visiblePanels: p.length, heading: (p[0]?.querySelector('h2')?.textContent || p[0]?.textContent || '').trim().slice(0, 30), panelTextLen: (p[0]?.textContent||'').length };
    })()`);
    console.log(` ${t}: ${r} ->`, JSON.stringify(panel));
  }

  console.log("\n=== 2. 对话框语义（抽屉 / Agent 提问弹层） ===");
  const drawer = await ev(send, `(() => {
    // 点一个「来源」chip 打开右抽屉
    const chip = [...document.querySelectorAll('button')].find(b => (b.textContent||'').startsWith('来源：'));
    if (!chip) return 'no chip';
    chip.click();
    return 'chip clicked';
  })()`);
  await sleep(800);
  const drawerSem = await ev(send, `(() => {
    const overlay = [...document.querySelectorAll('div.fixed.inset-0')];
    const aside = document.querySelector('aside');
    return {
      overlayCount: overlay.length,
      asideFound: !!aside,
      asideRole: aside?.getAttribute('role') || null,
      asideAriaModal: aside?.getAttribute('aria-modal') || null,
      asideAriaLabel: aside?.getAttribute('aria-label') || null,
      bodyScrollLocked: getComputedStyle(document.body).overflow,
      focusInAside: aside ? aside.contains(document.activeElement) : null,
      activeEl: document.activeElement?.tagName + '.' + (document.activeElement?.className||'').toString().slice(0,40),
      overlayIsButton: overlay[0] ? overlay[0].firstElementChild?.tagName : null,
    };
  })()`);
  console.log(" 抽屉:", JSON.stringify(drawerSem, null, 1));

  // Esc 关闭是否生效
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(500);
  const afterEsc = await ev(send, `(() => ({ asideStillOpen: !!document.querySelector('aside') }))()`);
  console.log(" Esc 后:", JSON.stringify(afterEsc));

  console.log("\n=== 3. 键盘可达性：Tab 序列前 25 个 ===");
  const focusables = await ev(send, `(() => {
    const sel = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
    const all = [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height > 0);
    return {
      total: all.length,
      first: all.slice(0, 25).map(e => {
        const r = e.getBoundingClientRect();
        return (e.textContent || e.placeholder || e.tagName).trim().slice(0, 22) + ' [' + Math.round(r.width) + 'x' + Math.round(r.height) + ']';
      }),
    };
  })()`);
  console.log(" 可聚焦元素总数:", focusables.total);
  console.log(" 前 25:", JSON.stringify(focusables.first, null, 0));

  console.log("\n=== 4. 深色模式 ===");
  const dark = await ev(send, `(() => {
    document.documentElement.classList.add('dark');
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const toRgb = (css) => { ctx.clearRect(0,0,1,1); ctx.fillStyle = '#000'; ctx.fillStyle = css; ctx.fillRect(0,0,1,1); const d = ctx.getImageData(0,0,1,1).data; return [d[0],d[1],d[2],d[3]/255]; };
    const lum = ([r,g,b]) => { const f=(v)=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}; return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
    const ratio = (a,b)=>{const l1=lum(a),l2=lum(b);return +(((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)).toFixed(2));};
    const bgOf = (el) => { let n = el; while (n && n !== document.documentElement.parentNode) { const cs = getComputedStyle(n); const c = toRgb(cs.backgroundColor); if (c[3] > 0.9) return c.slice(0,3); n = n.parentElement; } return [255,255,255]; };
    const bad = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('body *')) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      const fg = toRgb(cs.color); const bg = bgOf(el);
      const rt = ratio(fg.slice(0,3), bg);
      const px = parseFloat(cs.fontSize);
      const need = px >= 24 ? 3 : 4.5;
      if (rt < need) {
        const key = cs.color + px + bg.join();
        if (!seen.has(key)) { seen.add(key); bad.push({ t: (el.textContent||'').trim().slice(0,30), ratio: rt, px, color: cs.color, bg: 'rgb('+bg.join(',')+')' }); }
      }
    }
    return { bodyBg: getComputedStyle(document.body).backgroundColor, bodyColor: getComputedStyle(document.body).color, fails: bad.slice(0, 12), failCount: bad.length };
  })()`);
  console.log(JSON.stringify(dark, null, 1));

  const toggle = await ev(send, `(() => {
    document.documentElement.classList.remove('dark');
    // 页面里有没有深色模式开关？
    const btns = [...document.querySelectorAll('button,a')].map(b => (b.textContent||b.getAttribute('aria-label')||'').trim());
    return btns.filter(t => /深色|暗色|主题|theme|dark|light|亮色/i.test(t));
  })()`);
  console.log(" 深色模式开关:", JSON.stringify(toggle));

  console.log("\n=== 5. 减少动效 / 结构性检查 ===");
  const misc = await ev(send, `(() => ({
    reducedMotionRules: [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } })
      .filter(r => (r.cssText||'').includes('prefers-reduced-motion')).length,
    animateSpinCount: document.querySelectorAll('.animate-spin').length,
    detailsCount: document.querySelectorAll('details').length,
    detailsWithAria: [...document.querySelectorAll('details')].filter(d => d.querySelector('summary[aria-expanded], summary[aria-label]')).length,
    inputsWithAriaLabel: [...document.querySelectorAll('input,select')].filter(e => e.getAttribute('aria-label') || e.getAttribute('aria-labelledby')).length,
    inputsWithId: [...document.querySelectorAll('input,select')].filter(e => e.id).length,
    labelsWithFor: document.querySelectorAll('label[for]').length,
    inputTotal: document.querySelectorAll('input,select').length,
    numberInputsNoInputmode: [...document.querySelectorAll('input[type=number]')].filter(e => !e.getAttribute('inputmode')).length,
    lang: document.documentElement.lang,
  }))()`);
  console.log(JSON.stringify(misc, null, 1));
  process.exit(0);
})();