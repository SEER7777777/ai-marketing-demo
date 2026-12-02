// 从 __next_f 里找 hydration 错误，并捕获最早期的未处理异常
const PORT = 9333;
const base = `http://127.0.0.1:${PORT}`;
async function openPage() {
  const list = await (await fetch(`${base}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const errs = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      errs.push((d.exception?.description || d.text || "").slice(0, 700));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errs.push("CONSOLE: " + msg.params.args.map(a => a.value ?? a.description ?? a.type).join(" ").slice(0, 500));
    }
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send, errs };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { send, errs } = await openPage();
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__errs = [];
      window.addEventListener('error', e => window.__errs.push('ERROR: ' + (e.message||'') + ' @ ' + (e.filename||'') + ':' + (e.lineno||'')));
      window.addEventListener('unhandledrejection', e => window.__errs.push('REJECT: ' + String(e.reason && e.reason.stack || e.reason).slice(0,500)));
    `,
  });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
  await sleep(8000);

  const probe = await send("Runtime.evaluate", {
    expression: `(() => {
      const flight = (window.__next_f || []).map(x => {
        try { return JSON.stringify(x).slice(0, 120); } catch { return 'ERR'; }
      });
      return {
        windowErrs: window.__errs || [],
        cdprErrs: null,
        flightLen: flight.length,
        flightHasError: (window.__next_f || []).some(x => JSON.stringify(x).toLowerCase().includes('"error"')),
        flightSample: flight.slice(0, 3),
        bodyFirstText: document.body.innerText.slice(0, 200),
        nextErrorOverlay: !!document.querySelector('nextjs-portal'),
        portalHTML: document.querySelector('nextjs-portal') ? document.querySelector('nextjs-portal').innerHTML.slice(0, 400) : null,
      };
    })()`,
    returnByValue: true,
  });
  const v = probe.result?.result?.value;
  console.log("=== 页面内错误 ===");
  console.log(JSON.stringify(v?.windowErrs, null, 1));
  console.log("=== CDP 捕获错误 ===");
  console.log(JSON.stringify(errs.slice(0, 8), null, 1));
  console.log("=== flight ===");
  console.log(JSON.stringify({ len: v?.flightLen, hasError: v?.flightHasError, sample: v?.flightSample, overlay: v?.nextErrorOverlay }, null, 1));
  console.log("portal:", (v?.portalHTML || "(none)").slice(0, 400));
  process.exit(0);
})();