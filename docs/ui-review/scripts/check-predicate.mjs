// 自检：验证 dark-guard.mjs 的产物断言在「媒体查询版」产物上确实会 FAIL。
// 输入是 fixtures/css-media-dark.css —— 从真实 dev server 抓下来的、把
// @custom-variant dark 删掉后编译出来的产物（78763 字节，含 prefers-color-scheme 深色媒体查询）。
// 为什么要留着它：dev server 的文件监视器有时不重建 CSS，于是"源码改错了但产物还是旧的"，
// 光跑 dark-guard 会假通过。这个自检用固定输入证明断言本身是有效的。
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(here, "..", "..", "..");
const captured = process.argv[2] || join(here, "fixtures", "css-media-dark.css");

// 当前产物名字带 hash，重启 dev server 后可能变。所以按 dark-guard 的做法，
// 从页面 HTML 里取实际引用的那个 CSS，而不是写死文件名。
async function currentArtifact() {
  const html = await (await fetch("http://localhost:3000/", { headers: { "Cache-Control": "no-cache" } })).text();
  const link = (html.match(/\/_next\/static\/[^"']+\.css/g) || [])[0];
  if (!link) throw new Error("页面 HTML 里找不到 CSS 链接（dev server 没起来？）");
  const name = link.split("/").pop();
  const path = join(PROJECT, ".next", "dev", "static", "chunks", name);
  if (!existsSync(path)) throw new Error(`磁盘上找不到产物：${path}`);
  return { link, path, css: readFileSync(path, "utf8") };
}

function judge(css) {
  const scoped = /:is\(\.dark \*\)/.test(css);
  const pcsDark = /@media[^{]*prefers-color-scheme:\s*dark/.test(css);
  if (pcsDark) return { ok: false, why: "出现 @media (prefers-color-scheme: dark)：dark: 变体已退回跟随系统偏好" };
  if (!scoped) return { ok: false, why: "找不到 :is(.dark *) 限定写法" };
  return { ok: true, why: "被 .dark 限定，且无深色媒体查询" };
}

const bad = readFileSync(captured, "utf8");
console.log(`输入 A：fixture（删掉 @custom-variant 后编译出的真实产物）  ${captured}`);
console.log(`  体积=${bad.length}`);
console.log(`  含 :is(.dark *)        = ${/:is\(\.dark \*\)/.test(bad)}`);
console.log(`  含 prefers-color-scheme 深色媒体查询 = ${/@media[^{]*prefers-color-scheme:\s*dark/.test(bad)}`);
const rb = judge(bad);
console.log(`  断言判定 = ${rb.ok ? "PASS" : "FAIL"}  （${rb.why}）`);
console.log(`  → 期望 FAIL：${!rb.ok ? "符合 ✓" : "不符合 ✗"}`);

const good = await currentArtifact();
console.log(`\n输入 B：当前磁盘上的产物  ${good.link}`);
console.log(`  体积=${good.css.length}`);
const rg = judge(good.css);
console.log(`  断言判定 = ${rg.ok ? "PASS" : "FAIL"}  （${rg.why}）`);
console.log(`  → 期望 PASS：${rg.ok ? "符合 ✓" : "不符合 ✗"}`);

process.exit(!rb.ok && rg.ok ? 0 : 1);
