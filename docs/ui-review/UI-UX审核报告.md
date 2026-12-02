# 前端页面 UI/UX 审核报告

**项目**：`D:\ai_marketing_demo\web`（Next.js 16 + Tailwind v4 + shadcn/base-ui）
**审核时间**：2026-11-16
**审核对象**：单页应用 `app/page.tsx` → `components/copilot-shell.tsx`（三栏诊断工作台 + 5 个 Tab + 2 个弹层）
**审核方式**：源码逐行阅读 + 无头 Edge（CDP）实测 DOM/对比度/命中区/键盘焦点 + 1440 / 768 / 390 / 375 四档截图

> **修复状态**：本报告的问题已分三轮修完（S1/S2/S3、M1/M2/M3、加载态、标题层级、tablist 标签、预算空状态），
> 另外**深色模式已确认不做**并删掉了那套用不了的 `.dark` 变量（详见修复记录第五、六节）。
> 改了什么、怎么复验，见同目录 [`修复记录.md`](./修复记录.md)。下面保留原始发现与证据，方便对照。
> **仍未处理**：等待期骨架屏、移动端首屏顺序（已确认先不做，留档备查）。

---

## 一、总体结论

这套界面的**信息架构和视觉方向是稳的**：字号三档台阶、颜色只用「灰阶 + 品牌红 + 语义色」、`SectionCard` 靠留白分块不靠彩色侧条——这些都和 `docs/design-guide-v2.md` 的规则对得上，也基本做到了它自己要的效果。

问题集中在三类：

1. **有 1 个高危可访问性缺陷**：16 个表单控件全部没有无障碍名字（读屏软件只念「未填值」）。
2. **一组「说了但做不到」的文案**：评分卡说「拖动上面的预算滑块，这里会实时重算」，但它所在的「更多」Tab 里根本没有滑块。
3. **一批对比度不达标**：主按钮白字 3.68:1、单位后缀 2.63:1、Tab 未选中 4.22:1，都低于 WCAG AA 的 4.5:1。

明细见下，按严重度排序。

---

## 二、严重问题（必须修）

### S1. 16 个表单控件全部没有无障碍名字 —— 读屏用户无法填表

`components/left/profile-form.tsx` 里 `Label` 只渲染了文字，**没有 `htmlFor`，输入框也没有 `id` 关联**。

实测（1440px，`/` 首页）：

```
表单控件 16 个，无可见/无障碍标签的 16 个
  input[type=number] id=base-ui-_R_cm6aklrlb_ aria-label=null aria-labelledby=null
  select              id=...                   aria-label=null
```

- `labelsWithFor: 0` / `inputTotal: 16`
- 视觉上有「客单价」三个字，但它不是这个输入框的 label，读屏只会念「未填值，数字输入框」

**修法**（`profile-form.tsx` 的 `NumberField` / `RowField`）：

```tsx
function NumberField({ label, suffix, value, step = 1, onChange }) {
  const id = React.useId();          // 组件内生成稳定 id
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="block truncate text-xs font-medium text-slate-700">
        {label}
      </Label>
      <div className="relative">
        <Input id={id} type="number" inputMode="decimal" aria-describedby={`${id}-suffix`} ... />
        <span id={`${id}-suffix`} ...>{suffix}</span>
      </div>
    </div>
  );
}
```

`RowField`（三个下拉 + 5 个渠道输入）同样处理；下拉直接把 `<label>` 包住 `<select>`，或加 `aria-label={label}` 最省事。

顺带：13 个 `input[type=number]` 都**没有 `inputmode`**，手机上弹的是全键盘而不是数字键盘（`numberInputsNoInputmode: 13`）。

---

### S2. 抽屉打开后：没有模态语义、焦点不锁、背景能滚

实测（点「来源：…」chip 打开右侧抽屉）：

```
asideExists: true
asideRole: null          ← 没有 role="dialog"
asideAriaModal: null     ← 没有 aria-modal="true"
asideAriaLabel: null     ← 没有可访问名
bodyOverflow: "visible"  ← 背景没锁滚动
focusInside: false       ← 焦点还在背景的 chip 上
```

键盘连按 12 次 Tab，焦点**每次都在抽屉外面跑**：

```
OUT:BUTTON|来源：探店达人合作成本参考（模拟
OUT:BUTTON|来源：同商圈竞品内容与投放动态跟
OUT:BUTTON|核销
OUT:SUMMARY|查看依据与来源
...
```

背景也能滚（`scrollY: 600` 生效），手机上会「透传滚动」。

**修法**（`components/detail-drawer.tsx`）：给 `<aside>` 加 `role="dialog" aria-modal="true" aria-labelledby`；打开时把焦点移进去、`document.body.style.overflow = 'hidden'`；用 `inert` 或简易 focus trap 圈住焦点；关闭时把焦点还给触发它的 chip。

`ask-dialog.tsx`（Agent 提问弹层）是同一个问题，而且它**有意不支持 Esc 关闭**——这个决定本身可以，但必须配 `role="alertdialog"` + 自动聚焦第一个选项 + 焦点陷阱，否则键盘用户可能困住。

---

### S3. 「行动」Tab 勾选状态切走就丢，且没有任何提示

实测：

```
勾选后:        {"checked":"true",  "hint":"已勾选 1 / 5 项"}
切到预算再切回: {"checked":"false", "hint":"已勾选 0 / 5 项"}
```

原因：`ActionChecklist` 的 `useState` 挂在 Tab 面板组件上，base-ui 切换会卸载面板。

这是真实用户会踩的坑——勾了几项去预算 Tab 看一眼回来，勾全没了。而且 `导出 Markdown` 会把「待办」写进文件，等于导出错误状态。

**修法**：把 `checked` 提升到 `CopilotShell`，或落到 `localStorage`（这个项目已经有 `STORAGE_KEY` 的存档模式，沿用即可）。修之前至少要做到：切换 Tab 时不要静默清空。

---

## 三、中等问题（影响可信度 / 体验）

### M1. 文案承诺的控件不存在（3 处）

**① 评分卡说「拖动上面的预算滑块」，「更多」Tab 里没有滑块**

```
「更多」Tab 面板文本: "7 维评分卡 / 拖动上面的预算滑块，这里会实时重算 / 加权总分 3.2 / 5..."
sliderInThisPanel: false
```

滑块在「预算」Tab，隔着一次 Tab 切换。用户照着提示找，找不到。

改法二选一：把评分卡移到「预算」Tab 下方；或把 hint 改成「在「预算」Tab 拖动滑块，这里会同步重算」。

**② 单次模型版复用了 Agent 的加载文案**

`copilot-shell.tsx:344`：

```tsx
{info || "Agent 正在查行业基准、看竞品、算指标，通常 20–60 秒，请不要重复点击…"}
```

实测点「跑单次模型版」，屏幕上显示的是「**Agent** 正在查行业基准、看竞品、算指标」——但单次模型版**不查竞品、不调工具**（实际只发 1 个 `POST /api/diagnose`，23 秒返回）。这是在描述一个没发生的过程。

改法：`runSingle` 和 `runAgentMode` 各自设置 `info` 初值，单次版写「正在生成诊断（通常 20–40 秒）」。

**③ 预算留空时，模拟区间退化成「¥0 ~ ¥0」但其他指标照常输出**

```
预算表单 = ""  ->  cardValues: ["未填写", "¥0", "¥0 ~ ¥0", "57% ~ 63%", "¥22 ~ ¥34", "294 ~ 455 次"]
```

核销率区间、获客成本、曝光次数全都还在，只有金额区间归零。用户会以为「不花钱也能有 294~455 次曝光」。预算为 0 时应当整体进入空状态，而不是半数指标照常算。

### M2. 对比度不达标（WCAG AA 4.5:1）

实测（1440px，五个 Tab 结果一致）：

| 元素 | 现状 | 对比度 | 建议 |
| --- | --- | --- | --- |
| 主按钮「用 Agent 重新诊断」白字 | 白字 on `#fe2c55` | **3.68:1** | 底色换 `#d91e42`（4.98:1）或 `#cc1f43`（5.46:1） |
| 单位后缀「元/单」（16 处） | `slate-400` `#9ca3af` | **2.63:1** | 换 `#6b7280`（4.83:1） |
| 「单价日期 2026-11-15」 | `slate-400` | **2.63:1** | 同上 |
| Tab 未选中文字（行动/预算/问 AI/更多） | `foreground/60` | **4.22:1** | 提到 `/70`（5.77:1） |
| 顶部徽章「本地演示数据」 | `slate-500` on `#f2f3f5` | **4.29:1** | 换 `#5c6779`（5.15:1） |

注意：`docs/design-guide-v2.md` 第 83 行把 `#86909c` 标成「3.5:1」，并在第 85 行允许它承载「来源名、时间戳、免责声明」。但 WCAG AA **不豁免**这些——12px 的免责声明同样要求 4.5:1。这条内部规则本身建议一并修掉，否则会持续生产不达标文字。

`slate-400` 在全站被用了 **16+ 次**（单位后缀、时间戳、脚注、`text-slate-400` 的各种 hint），是这次对比度问题的主要来源。

### M3. 触摸目标普遍不足 44px（82 个）

390px 下实测 82 个交互元素高度 < 44px，其中：

- `input` 高 40px（表单主输入框）
- `select` 高 40px
- 术语气泡按钮「毛利率 / 核销率 / 复购率」**40×18px**
- Tab 项高 **25px**
- 「单价日期」链接 17px 高

`button.tsx` 的 `size` 里 `sm`/`xs` 都是 `h-10`（40px），比 44px 差 4px。Tab 的 25px 最严重——它是最主要的导航控件。

滑块拇指是 `size-5`（20px），虽然有 `after:-inset-2` 把命中区扩到 36px，仍不到 44px。

**修法**：Tab 项 `h-11`；`sm`/`xs` 尺寸改 `h-11`（或加 `py-` 撑开）；术语按钮加 `py-2 -my-2` 类扩大命中区而不改变视觉尺寸。

### M4. 深色模式不可用（但代码里留着一整套 .dark 变量）

`globals.css` 有完整的 `.dark { ... }` 定义，但：

- **页面上没有任何深色模式开关**（`深色模式开关: []`）
- 强制加 `.dark` 类后，19 处文字对比度崩掉：
  - 产品名 `1.12:1`、卡片标题「经营画像」`1.01:1`、「① 单店经济」`1.23:1`、「¥0」`1.01:1`

原因：组件里大量硬编码 `text-slate-900` / `text-slate-800` / `bg-white` 这类**固定浅色**，没有跟随语义令牌（`text-foreground` / `bg-card`）。

两条路选一条：**要么删掉 `.dark` 变量**（承认只做浅色，避免误导后来人）；**要么把硬编码色改成语义令牌**再补开关。现状是「有深色变量但永远用不上、用了就崩」，属于技术债。

### M5. 缺少加载骨架与无障碍状态播报

- 跑单次模型版时：`ariaBusy: 0`、`liveRegion: 0`——屏幕阅读器不会知道「正在生成」
- 结果区没有骨架屏，20~60 秒里只有一行文字在闪 spinner
- 按钮在加载中**没有 disabled**（`buttonsDisabled: 0`），可以重复点击（文案自己写着「请不要重复点击」，说明知道这个风险，但只靠文字拦不住）

`runSingle` / `runAgentMode` 开头有 `if (status === "loading") return;` 做逻辑拦截，这点是对的——只是视觉上按钮没变灰，用户不知道点了没用。

---

## 四、轻微问题（打磨项）

| # | 问题 | 位置 | 建议 |
| --- | --- | --- | --- |
| L1 | 标题层级从 H2 开始，H1 藏在页面中间（Hero 的结论句） | `diagnosis-hero.tsx:39` | 左栏卡片是 H2 但出现在 H1 之前；把产品名做成 H1，或把 Hero 提到左栏之前 |
| L2 | Tab 面板只有当前那个有 `aria-controls`，其余 4 个是 `null` | `ui/tabs.tsx` | base-ui 卸载面板导致；改用 CSS 隐藏（`hidden`）而非卸载，同时也顺带修好 S3 |
| L3 | Tab 栏没有 `aria-label` | `copilot-shell.tsx:400` | 加 `aria-label="诊断结果分类"` |
| L4 | 「行动」Tab 的 checkbox 20×20，无 `aria-label` | `action-checklist.tsx:122` | 用 `aria-labelledby` 指向那条行动标题 |
| L5 | 「问 AI」的判定结果没有 `role="status"`/`aria-live` | `guardrail-panel.tsx:69` | 提问后结果不会播报，加 `role="status"` |
| L6 | 负预算 `-500` 被接受，底部显示成「月预算 ¥」 | `profile-form.tsx` | 加 `min={0}` 与内联校验 |
| L7 | `text-[11px]` 出现 1 处，绕过了三档字号令牌 | `cost-panel.tsx:99` | 归到 `text-[12px]` |
| L8 | 左栏在 DOM 顺序里排第 2（`order-2`），键盘用户先在中间栏走一圈 | `copilot-shell.tsx:295` | 移动端视觉顺序 = DOM 顺序即可，桌面端用 grid 定位而非 order 反转 |
| L9 | 首次进入的「规则版」结果没有任何「这是本地算的、没调模型」的就地说明，只有顶部一行小字 | `copilot-shell.tsx:371` | Hero 上给规则版一个角标，和 Agent 版区分 |
| L10 | 移动端首屏 844px 里，结论 Hero 之前先铺了 3 行数据带 + 3 个按钮 + 一段说明 | 截图 `docs/ui-review/s-m390-top.png` | 手机上把「跑单次/Agent/回规则版」三个按钮收进「更多」，首屏只留结论 |

---

## 五、做得好的地方（建议保留）

1. **`SectionCard` 的分块方式**——白底 + 一条顶部分隔线 + 字号分层，没有彩色侧条、没有多层描边。这是「去 AI 面板感」最有效的一招。
2. **术语点击解释**（`Term` / `AutoTerm`）——用「点击」而不是 hover，手机上能用；自动给引擎输出的文案加解释，不用一处处手写。
3. **每处推荐都挂来源 chip**——`SourceChips` 点开右抽屉定位到具体来源，配合 `citationCounts` 显示「本次被引用 N 次」。这套溯源链路是产品的核心竞争力。
4. **合规声明常驻**（sticky TopBar + footer 三条）+ 「模拟」徽章 + 「不构成收益承诺」。做 AI 产品该有的边界感。
5. **降级路径清晰**——Agent 失败自动退回规则版，并显示原因；`dataIssues` 单独用琥珀色提示「得改数据，改措辞治不了」。
6. **成本面板**按浏览器统计 token 与花费，面试演示时是加分项。

---

## 六、建议的修复顺序

**第一梯队（半天内，影响可用性）**
1. S1 表单无障碍名字（`useId` + `htmlFor`）
2. S3 勾选状态提升到父组件
3. M1-② 单次模型版加载文案

**第二梯队（1 天，影响专业度）**
4. S2 抽屉/弹层的模态语义 + 焦点陷阱 + 滚动锁定
5. M2 五处对比度（改 `slate-400` 与主按钮底色）
6. M1-① 评分卡 hint 与实际位置对齐

**第三梯队（排期项）**
7. M3 触摸目标（Tab 与按钮高度）
8. M4 深色模式：删变量 或 改语义令牌
9. M5 骨架屏 + `aria-busy` + 加载态禁用按钮
10. 轻微项按需

---

## 七、复核方式

所有结论均可用以下方式复现（`web/` 目录下）：

```bash
# 必须用 localhost，不能用 127.0.0.1
# Next.js 16 会拦掉来自 127.0.0.1 的 dev 资源，导致 React 完全不 hydrate
node .review/contrast.mjs 1440 900 0   # 对比度
node .review/mobile.mjs                # 四档宽度几何/触摸目标
node .review/aria.mjs                  # ARIA 与文案核对
node .review/state-loss.mjs            # Tab 状态丢失
node .review/drawer.mjs                # 抽屉模态与焦点
```

截图见 `docs/ui-review/`：
- `s-budget-1440.png` — 桌面预算 Tab
- `s-drawer.png` — 依据抽屉（注意背景未变暗、无焦点锁定）
- `s-askai.png` — 问 AI 面板
- `s-m390-top.png` — 移动端 390px 全页（页高 4744px）
- `s-m390-budget.png` — 移动端预算 Tab

> ⚠️ 审核过程中发现一个**环境陷阱**（不是代码 bug，但会浪费大量时间）：用 `http://127.0.0.1:3000` 打开时，Next.js 16 拦截 `/_next/hmr` 跨源请求，页面 HTML 正常渲染但 **React 完全不 hydrate**——所有 Tab、按钮、折叠区点了都没反应，看起来像整个应用坏了。改用 `http://localhost:3000` 一切正常（实测纤维节点 528）。
>
> 建议在 `next.config.ts` 加 `allowedDevOrigins: ['127.0.0.1']`，避免下次调试时误判。