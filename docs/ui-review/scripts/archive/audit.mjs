// 用 Edge headless + CDP 实测 DOM，拿到可复现的证据
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;

async function cdp(url) {
  const list = await (await fetch(`${base}/json/list`)).json();
  let page = list.find((t) => t.type === "page" && t.url.includes(url));
  if (!page) {
    page = await (await fetch(`${base}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  return { send, ws };
}

const AUDIT = `
(() => {
  const out = {};
  const de = document.documentElement;
  out.viewport = { w: window.innerWidth, h: window.innerHeight };
  out.scrollWidth = de.scrollWidth;
  out.hasHScroll = de.scrollWidth > window.innerWidth + 1;

  // 找出真实溢出元素：右边界超出视口且自身宽度合理
  const over = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right > window.innerWidth + 1) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
      over.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 140),
        text: (el.textContent || '').trim().slice(0, 40),
        right: Math.round(r.right),
        width: Math.round(r.width),
      });
    }
  }
  out.overflowEls = over.slice(0, 25);
  out.overflowCount = over.length;

  // 对比度计算
  const lum = (c) => {
    const [r, g, b] = c.map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const parse = (s) => {
    const m = s.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map((x) => parseFloat(x.trim()));
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  };
  const bgOf = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      const b = parse(cs.backgroundColor);
      if (b && b.a > 0.5) return b.rgb;
      n = n.parentElement;
    }
    return [255, 255, 255];
  };
  const contrast = (fg, bg) => {
    const l1 = lum(fg), l2 = lum(bg);
    return +(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
  };

  const seen = new Map();
  const lowContrast = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!hasText) continue;
    const cs = getComputedStyle(el);
    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const ratio = contrast(fg.rgb, bg);
    const px = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = px >= 24 || (px >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    if (ratio < need) {
      const key = cs.color + '|' + px + '|' + bg.join(',');
      const entry = {
        text: (el.textContent || '').trim().slice(0, 44),
        cls: (el.className || '').toString().slice(0, 90),
        color: cs.color,
        bg: 'rgb(' + bg.join(',') + ')',
        px, ratio, need,
      };
      if (!seen.has(key)) { seen.set(key, entry); lowContrast.push(entry); }
      else seen.get(key).count = (seen.get(key).count || 1) + 1;
    }
  }
  out.lowContrast = lowContrast.slice(0, 20);
  out.lowContrastUnique = lowContrast.length;

  // 小触控目标
  const small = [];
  for (const el of document.querySelectorAll('button, a, input, select, [role="tab"], [role="checkbox"]')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.height < 24 || r.width < 24) {
      small.push({
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || el.getAttribute('aria-label') || el.placeholder || '').trim().slice(0, 30),
        w: Math.round(r.width), h: Math.round(r.height),
      });
    }
  }
  out.smallTargets = small.slice(0, 20);

  // 无障碍采样
  out.a11y = {
    inputsNoLabel: [...document.querySelectorAll('input, select, textarea')].filter((el) => {
      if (el.type === 'hidden') return false;
      const id = el.id;
      if (id && document.querySelector('label[for="' + CSS.escape(id) + '"]')) return false;
      if (el.closest('label')) return false;
      if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
      return true;
    }).map((el) => ({ type: el.type, ph: el.placeholder, name: el.name })),
    iconButtonsNoName: [...document.querySelectorAll('button')].filter((b) => {
      const txt = (b.textContent || '').trim();
      return !txt && !b.getAttribute('aria-label') && !b.getAttribute('title');
    }).map((b) => (b.className || '').toString().slice(0, 80)),
    h1: [...document.querySelectorAll('h1')].map((h) => (h.textContent || '').trim().slice(0, 40)),
    headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => h.tagName + ':' + (h.textContent || '').trim().slice(0, 22)),
    imgsNoAlt: [...document.querySelectorAll('img')].filter((i) => !i.alt).length,
    langSet: document.documentElement.lang,
    mainLandmarks: document.querySelectorAll('main').length,
  };

  // 字号分布（看层级是否塌陷）
  const sizes = {};
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const px = getComputedStyle(el).fontSize;
    sizes[px] = (sizes[px] || 0) + 1;
  }
  out.fontSizes = sizes;

  // 页面高度与首屏信息密度
  out.pageHeight = de.scrollHeight;
  out.firstScreenTexts = [...document.querySelectorAll('body *')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.top < window.innerHeight && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 3);
  }).length;

  return out;
})()
`;

(async () => {
  const url = process.argv[2] || "http://127.0.0.1:3000/";
  const width = Number(process.argv[3] || 1440);
  const height = Number(process.argv[4] || 1000);
  const { send } = await cdp(url);
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile: process.env.MOBILE === "1",
  });
  await send("Page.navigate", { url });
  await new Promise((r) => setTimeout(r, 4500));
  const res = await send("Runtime.evaluate", {
    expression: AUDIT, returnByValue: true, awaitPromise: false,
  });
  const val = res.result?.result?.value;
  if (!val) {
    console.log("EVAL ERROR", JSON.stringify(res.result).slice(0, 800));
    process.exit(1);
  }
  console.log(JSON.stringify(val, null, 2));
  process.exit(0);
})();