// 用 CDP 精确截图（真实设备视口 + 全页高度），并抓取关键状态
import { writeFileSync, mkdirSync } from "node:fs";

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

(async () => {
  const [w, h, out, mobile] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4], process.argv[5] === "1"];
  const { send } = await openPage();
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(5000);

  const metrics = await send("Runtime.evaluate", {
    expression: `JSON.stringify({sw:document.documentElement.scrollWidth, sh:document.documentElement.scrollHeight, iw:window.innerWidth})`,
    returnByValue: true,
  });
  const m = JSON.parse(metrics.result.result.value);
  console.log("metrics", m);

  const shot = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: w, height: Math.min(m.sh, 6000), scale: 1 },
  });
  const buf = Buffer.from(shot.result.data, "base64");
  writeFileSync(out, buf);
  console.log("wrote", out, buf.length);
  process.exit(0);
})();