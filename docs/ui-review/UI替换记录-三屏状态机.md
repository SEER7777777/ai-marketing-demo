# Tab → 三屏状态机：UI 替换记录

> 日期：2026-11-17
> 目标：把 `proto/prototype.html` 的 B+D 混合风格搬进 `web/`，替换原来的 5 个 Tab。
> 红线：**只动 UI，不动业务逻辑**。

---

## 一、这道红线是怎么守住的

### 没动的文件（一个字节都没改）

| 目录 | 内容 | 验证方式 |
| --- | --- | --- |
| `lib/engine/*` | 诊断、评分、预算、策略、模拟、派生比例 | 文件修改时间仍是 9/26–10/18 |
| `lib/agent/*` | Agent 主循环、工具、审校、提问 | 未出现在改动列表里 |
| `lib/ai/*` | 模型客户端、schema、prompt、成本 | 同上 |
| `app/api/*` | 4 个接口（diagnose / agent / resume / eval） | 同上 |
| `lib/mock.ts`、`mocks/*.json` | 示例数据 | 修改时间 9/24 |

### 新增的 6 个组件全部是「只读展示层」

| 文件 | 职责 | 数据来源 |
| --- | --- | --- |
| `components/result/profile-onboarding.tsx` | 表单屏 | 透传 `profile` / `onChange` |
| `components/result/diagnosis-running.tsx` | 诊断中 | 无（纯动画） |
| `components/result/profile-summary.tsx` | 左侧画像摘要 | `profile` + `derive.ts` 三个纯函数 |
| `components/result/summary-grid.tsx` | 并列摘要框 | `diagnosis.problems/opportunities` + 指标注册表 |
| `components/result/result-drawer.tsx` | 抽屉外壳 | 无 |
| `components/result/finding-detail.tsx` | 框内详情 | `finding.*` + `actions` + `dataGaps` |

**关键约束**：这 6 个文件里**没有一行计算业务数字**。
所有数都从引擎既有出口取（`diagnosis.*`、`buildMetricRegistry`、`buildActions`、`buildScoreCard`…）。
框里出现的每个数字都能追到 `lib/engine/` 里的一行。

### 唯一被改的业务邻近文件

`components/left/profile-form.tsx` —— 只改了三处**展示**：

1. 加 `variant` 参数（`plain` 不套卡片 / `section` 保持原样）
2. 标签去掉重复单位（`30 天售出单数` → `30 天售出`）
3. `pr-14` → `pr-16`，给 `元/单`、`元/月` 这类两字单位留位置

`onChange` 里每一个 `onChange({...})`、每一条校验、每一个 `Disclosure` 都没有改。

---

## 二、三屏状态机

```
┌──────────────────┐  点「开始诊断」  ┌──────────────┐  动画跑完   ┌──────────────────┐
│ ① onboarding     │ ─────────────→ │ ② running    │ ─────────→ │ ③ result         │
│ 只有表单，无右侧   │                │ 4 步逐条打勾  │            │ 左画像 + 右并列框 │
└──────────────────┘                └──────────────┘            └──────────────────┘
        ↑                                                              │
        └──────────────── 「改数据重新诊断」 ───────────────────────────┘
```

### 实现要点（踩过的坑）

**坑 1：屏 2 和屏 3 同时渲染**
第一版把 `showResult` 写成 `view === "running" && animationDone && ...`，
同时又用 `view === "running"` 渲染进度屏 —— 两个条件同时为真，截图上能看到
「正在读你的经营画像」和「诊断结果」上下叠在一起。
修法：进度屏的条件改成 `view === "running" && !showResult`，并加了一条自动化断言
「屏2 已让位（三屏互斥）」。

**坑 2：用 effect 切屏触发 lint 报错**
最初用 `useEffect → setView("result")` 推进，`react-hooks/set-state-in-effect`
直接报 error（渲染后同步再改 state，会级联渲染）。
改成**推导值**：`showResult` 是个纯布尔表达式，不再需要额外 state。
副作用只有定时器那一处，且在 `setTimeout` 回调里改 state —— 这属于合法用法。

**坑 3：`diagnosis.metrics` 只有 4 个指标**
摘要把 `月预算 / 目标提升 / 毛利率` 映射到指标时全是空 —— 因为 `DEFAULT_METRIC_KEYS`
只暴露 4 格。改用引擎里本来就有的 `buildMetricRegistry`（7 个全量）传给网格，
框就都有数字了。**注意这不是新算**，注册表本来就是既有出口。

**坑 4：抽屉里「接下来做什么」整块不显示**
`buildActions` 会把策略标题的前缀剥掉（`"达人：从广撒…"` → `"从广撒…"`），
所以按 `action.title.includes("达人")` 全匹配不上。
改成同时匹配 `title + detail`，`detail` 里保留了完整描述。

---

## 三、原来的 5 个 Tab 去哪了

**一个都没丢，全部换成了并列框 + 抽屉**：

| 原 Tab | 现在的位置 |
| --- | --- |
| 诊断 | 并列摘要框（每张框点开就是原来的 detail + evidence + sourceChips） |
| 行动 | 底部快捷框「行动清单 5 条」→ 抽屉（`ActionChecklist` 组件原样复用） |
| 预算 | 快捷框「预算与模拟 可拖动」→ 抽屉（`BudgetPanel` 原样复用） |
| 问 AI | 快捷框「问 AI 有边界」→ 抽屉（`GuardrailPanel` 原样复用） |
| 更多 | 快捷框「7 维评分卡 3.7/5」→ 抽屉（`ScoreCard` + `GlossaryPanel` 原样复用） |

另外两个入口：
- `Agent 过程` 按钮 → `TracePanel` 抽屉（只在跑过 Agent 后出现）
- `查看全部引用来源` → `SourcePanel` 抽屉

**状态保留问题**：行动清单的勾选状态 `checkedActions` 仍然放在 `CopilotShell` 里。
原来注释里写的原因是「Tab 切换会卸载面板组件」；换成抽屉后同样会卸载，
所以这条设计继续有效，没有退化。

---

## 四、无障碍没有削弱

抽屉的 4 条（沿用旧 `DetailDrawer` 的实现，一条没少）：

1. `role="dialog"` + `aria-modal="true"` + `aria-labelledby`
2. 打开时焦点移入，关闭时还给触发元素（`restoreRef`）
3. Tab / Shift+Tab 焦点陷阱，只在抽屉内循环
4. 锁背景滚动，关闭时恢复

新增的：

5. `prefers-reduced-motion` 下所有动画压到 0.01ms（`globals.css`）
6. **标题层级没破**：`H1` 仍然只有 `TopBar` 里的产品名一处。
   我一开始把表单标题和「诊断结果」都写成了 `h1`，导致一页 3 个 `h1` ——
   被自动化断言抓出来，已降为 `h2`。
7. 每张并列框是 `<button>` 且带完整 `aria-label`（`P0 预算结构：达人探店吃掉了…，点击查看详情`）
8. 单位只在框内之后，仍通过 `aria-describedby` 进无障碍树，读屏照念「客单价，元/单」

---

## 五、视觉：B + D 具体混了什么

**从 B（Bento）拿的**
- 16px 圆角 + 极浅阴影 + hover 抬 2px（`globals.css` 的 `.tile` / `.tile-interactive`）
- 第一张框跨两列放大 + 淡粉渐变（一屏一个主角）
- 剩余框数为奇数时，最后一张补满两列 —— 否则 2 列网格会留半格白

**从 D（高密度）拿的**
- 每张框强制带 `P0/P1/P2`
- 每张框强制带「主数字 + 是什么 + 基准对照」
- 框内摘要不写「为什么」，只写「是什么」

**改掉的旧问题**
- `body` 背景从 `#f2f3f5` 改成 `#f5f5f7`（更中性、更接近纸）
- 指标卡不再铺语义底色（沿用 v2 规范）

---

## 六、实测验收

脚本：`docs/ui-review/_verify-ui.cjs`（用 CDP 驱动真实 Edge，跑真实 Next.js 页面）

```bash
cd web && node docs/ui-review/_verify-ui.cjs
```

**30 项全部通过**，覆盖：

- 屏 1：只有表单、没有右侧、没有画像栏、`H1` 只有一个、标签无重复单位
- 屏 2：诊断中出现、四步打勾
- 屏 3：结果出现、左栏出现、6 张并列框、每张都有数字、无横向溢出
- **三屏互斥**：结果出现后进度屏必须消失
- 抽屉：点框打开、有「为什么这么判断」、有依据原文、有来源、**有「接下来做什么」**
- 四个快捷入口 + 引用来源抽屉都能开
- ESC 关闭
- 改数据回表单、第二次诊断仍能出结果
- 没有非 favicon 的网络失败、没有 JS 异常

截图在 `docs/ui-review/shots/`：
`01-onboarding.png` / `02-running.png` / `03-result.png` / `04-drawer-finding.png`

---

## 七、已知遗留（都不是这次引入的）

| 问题 | 状态 |
| --- | --- |
| `favicon.ico` 404 | 改造前就有（`app/` 下没有图标文件） |
| `copilot-shell.tsx:119` lint error（`set-state-in-effect`） | 改造前就有（`localStorage` 水合的旧写法），第 100 行 → 现 119 行，逻辑未动 |

这两条我**没有顺手改**，因为它们的修法会影响业务行为（水合时机）或需要新增资源文件，
不属于「只替换 UI」的范围。要处理的话建议单独开一轮。

---

## 八、怎么跑

```bash
cd web
npm run dev        # 已有 dev server 在 3000 就跑起来了
```

打开 `http://localhost:3000`：

1. 未填画像时会停在表单屏（mock 默认已填好，所以按钮一开始就是可点的）
2. 点「开始诊断」→ 4 步进度 → 结果页
3. 点任意并列框 → 右侧抽屉看依据、动作、来源
4. 点「改数据重新诊断」→ 回表单屏
5. 结果页右上角仍然可以「跑单次模型版」/「用 Agent 重新诊断」，行为与替换前完全一致
