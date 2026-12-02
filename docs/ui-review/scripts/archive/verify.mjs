// 用真实 CDP 鼠标/键盘事件复测：Tab 切换、抽屉打开、展开折叠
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
async function rectOf(send, expr) {
  return ev(send, `(() => { const el = ${expr}; if(!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
}
async function clickAt(send, x, y) {
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

(async () => {
  const { send } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(4500);

  console.log("=== A. Tab 真实点击 ===");
  for (const t of ["行动", "预算", "问 AI", "更多", "诊断"]) {
    const rect = await rectOf(send, `[...document.querySelectorAll('[role="tab"]')].find(e => (e.textContent||'').trim() === ${JSON.stringify(t)})`);
    if (!rect) { console.log(` ${t}: 找不到 tab`); continue; }
    await clickAt(send, rect.x, rect.y);
    await sleep(1000);
    const active = await ev(send, `(() => {
      const activeTab = document.querySelector('[role="tab"][data-active], [role="tab"][aria-selected="true"]');
      const panels = [...document.querySelectorAll('[role="tabpanel"]')].map(p => ({
        hidden: p.hasAttribute('hidden') || getComputedStyle(p).display === 'none',
        h: Math.round(p.getBoundingClientRect().height),
        head: (p.querySelector('h2')?.textContent || '').trim().slice(0, 26),
      }));
      return { activeTab: (activeTab?.textContent||'').trim(), panels };
    })()`);
    console.log(` 点「${t}」-> activeTab=${active.activeTab} | 面板:`, JSON.stringify(active.panels));
  }

  console.log("\n=== B. 展开折叠后点「来源」chip 打开抽屉 ===");
  const sumRect = await rectOf(send, `[...document.querySelectorAll('summary')].find(s => (s.textContent||'').includes('查看依据与来源'))`);
  console.log(" 首个「查看依据与来源」summary:", JSON.stringify(sumRect));
  if (sumRect) { await clickAt(send, sumRect.x, sumRect.y); await sleep(700); }
  const chipRect = await rectOf(send, `[...document.querySelectorAll('button')].find(b => (b.textContent||'').startsWith('来源：') && b.getBoundingClientRect().height > 0)`);
  console.log(" 可见来源 chip:", JSON.stringify(chipRect));
  if (chipRect) {
    await clickAt(send, chipRect.x, chipRect.y);
    await sleep(1000);
  }
  const drawer = await ev(send, `(() => {
    const aside = document.querySelector('aside');
    const overlays = [...document.querySelectorAll('div')].filter(d => {
      const cs = getComputedStyle(d);
      return cs.position === 'fixed' && cs.zIndex !== 'auto' && d.className.includes('inset-0');
    });
    return {
      asideFound: !!aside,
      asideRect: aside ? (r => ({ x: Math.round(r.x), w: Math.round(r.width), top: Math.round(r.top) }))(aside.getBoundingClientRect()) : null,
      role: aside?.getAttribute('role') ?? null,
      ariaModal: aside?.getAttribute('aria-modal') ?? null,
      ariaLabel: aside?.getAttribute('aria-label') ?? null,
      tabbableInAside: aside ? aside.querySelectorAll('a[href],button,input,summary,select,[tabindex]:not([tabindex="-1"])').length : 0,
      focusInAside: aside ? aside.contains(document.activeElement) : null,
      activeEl: document.activeElement?.tagName + ' | ' + (document.activeElement?.textContent||'').trim().slice(0,20),
      bodyOverflow: getComputedStyle(document.body).overflow,
      overlayCount: overlays.length,
    };
  })()`);
  console.log(JSON.stringify(drawer, null, 1));

  console.log("\n=== C. 抽屉打开时能否 Tab 逃到背景 ===");
  for (let i = 0; i < 8; i++) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await sleep(120);
    const where = await ev(send, `(() => {
      const a = document.activeElement;
      const aside = document.querySelector('aside');
      return { el: a.tagName + ':' + (a.textContent||a.placeholder||'').trim().slice(0,18), inAside: aside ? aside.contains(a) : null };
    })()`);
    if (where.inAside === false && where.el !== "BODY:") console.log(` Tab#${i+1} 焦点跑到抽屉外 ->`, where.el);
    else if (i === 7) console.log(` 8 次 Tab 后焦点:`, where.el, "inAside:", where.inAside);
  }

  console.log("\n=== D. 表单标签关联 ===");
  const form = await ev(send, `(() => {
    const out = [];
    for (const el of document.querySelectorAll('input,select')) {
      const id = el.id;
      const labelEl = id ? document.querySelector('label[for="' + CSS.escape(id) + '"]') : null;
      const wrapLabel = el.closest('label');
      out.push({
        type: el.type || el.tagName,
        id: id || null,
        visibleText: (labelEl?.textContent || wrapLabel?.textContent || '').trim().slice(0, 16) || null,
        ariaLabel: el.getAttribute('aria-label'),
        ariaLabelledby: el.getAttribute('aria-labelledby'),
        accessible: !!(labelEl || wrapLabel || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')),
      });
    }
    return out;
  })()`);
  const unlabeled = form.filter(f => !f.accessible);
  console.log(` 表单控件 ${form.length} 个，无可见/无障碍标签的 ${unlabeled.length} 个`);
  console.log(" 样本:", JSON.stringify(form.slice(0, 5), null, 1));
  process.exit(0);
})();