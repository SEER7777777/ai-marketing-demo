# 信息架构与组件树

> 版本：v2（2026-11-18）
> v1 记的是「三栏 + 5 个 Tab」的旧结构。UI 换成**三屏状态机 + 结果页左右并列 + 单一抽屉**之后，这份文档没跟着改，属于文档滞后；本版按 `web/` 目录里**已经写好的代码**重写，不是设想。
> 凡是本文提到的行为，代码里都有对应实现。改动时请连同本文件的「五、历史差异与未清理项」一起更新。

---

## 一、页面信息架构

### 1.1 顶栏（常驻）

`components/top-bar.tsx`，`sticky top-0`

- 产品名（整页唯一 `H1`）：抖音生活服务 营销诊断 Copilot
- 演示标识徽章：本地演示数据 · 非真实投放
- 常驻合规声明：AI 建议仅供参考，不构成收益承诺

### 1.2 主体：三屏状态机

页面不再用 Tab 平铺，改成一个状态机。`components/copilot-shell.tsx` 里的 `view` 只决定**渲染哪一屏**，不影响任何一次 fetch 或引擎调用。

| 屏 | `view` | 渲染组件 | 说明 |
|---|---|---|---|
| 屏 1 表单 | `onboarding` | `result/profile-onboarding.tsx` → `left/profile-form.tsx` | 未填画像时只显示表单，右侧什么都没有；标题用 `H2`（`H1` 固定留给顶栏产品名） |
| 屏 2 诊断中 | `running` | `result/diagnosis-running.tsx` | 四步打勾动画，合计 `1740ms`（380+520+460+380），是**最短展示时长** |
| 屏 3 结果 | `running` 且动画走完且不在等模型 | 见 1.3 | 由派生值 `showResult` 判定，不用 effect 改 state |

`showResult = view === "running" && animationDone && status !== "loading" && status !== "awaiting"`

> 为什么用派生值而不是 `useEffect` + `setView`：那样会在一次渲染后再改一次 state，触发级联渲染；而且「规则版立刻好」和「模型版要等几十秒」两个入口得各写一套切屏时序。推导成纯函数后条件只有一条。

### 1.3 屏 3：结果页（左右并列，桌面 `lg` 起两列）

`lg:grid-cols-[232px_minmax(0,1fr)]`

**左列 —— 经营画像摘要（只读）**：`result/profile-summary.tsx`

- 三个分组：**单店经济 / 转化表现 / 内容与预算**；字段为 `null` 显示 `—`，不估
- 比例字段（核销率 / 复购率 / 毛利率）由 `engine/derive.ts` 现算，不读存量值
- 底部「改数据重新诊断」按钮 → 回屏 1（`onEdit` → `clearResults`，同时清掉试算预算和抽屉）
- 从原表单位置移过来并收窄到 232px：画像只是「刚才填的事实」，不该和结论抢版面

**右列 —— 诊断结果**：`section aria-label="诊断结果"`

自上而下：

1. **标题行**：`H2 诊断结果` + 「按严重程度排序 · 点任意一张框看详情」+ 四个操作按钮
   - `过程：N 轮`（仅 Agent 版有结果时出现）→ 打开 trace 抽屉
   - `跑单次模型版` / `用 Agent 重新诊断` / `重跑`（重跑 = 规则版，不调模型）
2. **状态行**（`role="status"` `aria-live="polite"`）：结果来源（规则版 / 单次模型版 / Agent 版）+ 当前状态
   - 降级时显示「已退回规则版：{原因}」，不假装成功
   - 空闲时说明「规则版结果，不花 token」
3. **数据矛盾提示**（琥珀色，条件渲染）：`agentRun.critique` 里 `kind === "data"` 的问题
   - 文案明确「这些是数据本身的问题，改措辞解决不了」，要求商家回去核对
4. **一句话结论卡**：`diagnosis.headline` + 三个决策数字（待处理问题数 / 可抓机会数 / 诊断可信度 %）
5. **并列摘要框**：`result/summary-grid.tsx`
   - 每张框 = 一个 problem 或 opportunity，带 P0/P1/P2、分类标签、主数字
   - 主数字来自指标白名单，取不到就不显示，不编
   - 点击 → 打开 finding 抽屉
6. **四个入口小卡**（移动 2 列 / `sm` 起 4 列）：行动清单 / 预算与模拟 / 7 维评分卡 / 问 AI
   - 全部 `setDrawer(...)`，不跳页
7. **脚注**：「数字来自规则引擎的纯函数计算，模型只改写措辞」+「查看全部引用来源」→ evidence 抽屉
8. **成本面板**：`cost-panel.tsx`，每次模型调用后刷新

### 1.4 单一抽屉：`result/result-drawer.tsx`

所有二级内容走同一个抽屉，7 种：

| `DrawerKind` | 内容组件 | 入口 |
|---|---|---|
| `finding` | `result/finding-detail.tsx` | 点摘要框 |
| `actions` | `center/action-checklist.tsx` | 入口卡 |
| `budget` | `center/budget-panel.tsx`（含模拟区间） | 入口卡 |
| `score` | `center/score-card.tsx` + `glossary-panel.tsx` | 入口卡 |
| `guardrail` | `guardrail-panel.tsx` | 入口卡「问 AI」（内含追问输入框 + 拒答示例） |
| `evidence` | `right/source-panel.tsx` | 脚注链接 |
| `trace` | `trace-panel.tsx` | 「过程：N 轮」 |

无障碍：`role="dialog" aria-modal`、打开时焦点移入、`Tab` 循环圈在面板内、`Escape` 关闭、`body.overflow = hidden`、关闭后焦点还给触发元素。

### 1.5 弹层：Agent 提问

`ask-dialog.tsx`，`pending` 非空时出现。商家答完 → `POST /api/agent/resume` 接着跑；也可以跳过。

---

## 二、组件树

```
app/page.tsx                        页面入口，只挂一个 CopilotShell
└─ components/copilot-shell.tsx     全局状态中枢 + 三屏状态机（842 行）
   ├─ components/top-bar.tsx        H1 产品名 / 演示徽章 / 合规声明（sticky）

   ├─ 屏 1  onboarding
   │  └─ result/profile-onboarding.tsx      表单屏外壳 + 标题
   │     └─ left/profile-form.tsx           经营画像表单（受控，variant="plain"）
   │        ├─ engine/followup.ts           getMissingSlots → 「还有 N 项待补」
   │        └─ 渠道合计 vs 月预算的差额提示

   ├─ 屏 2  running
   │  └─ result/diagnosis-running.tsx       四步打勾动画 + 已等待秒数
   │     └─ 导出 DIAGNOSIS_ANIMATION_MS

   ├─ 屏 3  result
   │  ├─ result/profile-summary.tsx         左列只读画像（232px）
   │  └─ section 诊断结果
   │     ├─ 标题行 + 四个操作按钮
   │     ├─ 状态行（role=status）
   │     ├─ 数据矛盾提示（条件渲染）
   │     ├─ 一句话结论卡 + 三个决策数字
   │     ├─ result/summary-grid.tsx        并列摘要框
   │     │  └─ buildSummaryTiles()          finding → SummaryTile
   │     ├─ 四个入口小卡（actions / budget / score / guardrail）
   │     └─ cost-panel.tsx                 本次调用的 token 与花费

   ├─ result/result-drawer.tsx              单一抽屉外壳（7 种内容）
   │  ├─ result/finding-detail.tsx          finding + 依据 + 来源 + 建议行动
   │  ├─ center/action-checklist.tsx        可勾选行动清单 + 导出 Markdown
   │  ├─ center/budget-panel.tsx            预算分配 + 滑块 + 模拟区间 + 推算前提
   │  ├─ center/score-card.tsx              7 维评分卡
   │  ├─ glossary-panel.tsx                 名词表
   │  ├─ guardrail-panel.tsx                能力白名单 + 拒答示例 + 追问输入
   │  ├─ right/source-panel.tsx             来源列表（名称/时间/可信度/版本）
   │  └─ trace-panel.tsx                    Agent 运行过程
   │
   ├─ ask-dialog.tsx                        Agent 提问弹层
   └─ 恢复示例数据按钮（仅非结果屏）

共用展示件
├─ section-card.tsx          分区卡片外壳（带标题/副标题/折叠）
├─ metric-card.tsx           指标卡（主数字 + 单位 + 语气色）
├─ source-chips.tsx          来源小标签，点击联动高亮
├─ auto-term.tsx / term.tsx  术语自动标注（读 lib/glossary.ts）
├─ disclosure.tsx            「查看依据」折叠区（原生 <details>）
└─ ui/                       shadcn 基础件：badge button checkbox input label slider tabs
```

---

## 三、数据与逻辑层

```
app/
├─ page.tsx                             只挂 CopilotShell
├─ layout.tsx                           html lang / metadata
└─ api/
   ├─ diagnose/route.ts                 单次模型版：补全 → 调模型 → 校验 → 闸门 → 返回
   ├─ agent/route.ts                    Agent 版：多轮工具循环
   ├─ agent/resume/route.ts             商家答完后续跑
   └─ dev-eval / dev-agent / dev-agent-ask / dev-tool-test    开发与调试用

lib/
├─ types.ts                  全部结构化 JSON 类型（唯一数据字典）
├─ mock.ts                   把 mock/*.json 收成带类型的出口
├─ engine/                   判断层：纯函数，不调模型
│  ├─ diagnose.ts            规则版诊断（本地 mock）
│  ├─ derive.ts              派生比例：核销率 / 复购率 / 毛利率
│  ├─ metrics.ts             指标注册表（7 个，其中 4 个进默认卡位）
│  ├─ score.ts               7 维评分（权重 20/20/15/15/10/10/10）
│  ├─ budget.ts              预算分配规则
│  ├─ simulate.ts            指标区间（明确标注「模拟」）
│  ├─ strategy.ts            五渠道策略（供 actions 使用）
│  ├─ actions.ts             行动清单（策略的「为什么」沉进每条动作）
│  ├─ extract.ts             从渠道备注抽槽位（纯规则）
│  ├─ followup.ts            缺失槽位判定
│  ├─ guardrail.ts           能力白名单 + 拒答规则
│  ├─ derive-finding.ts      补齐卡片字段（模型没写的由引擎推导）
│  └─ safe.ts                空值兜底
├─ ai/                       模型接入层
│  ├─ client.ts              调模型（超时 / tools / 流式无）
│  ├─ prompt.ts              单次版提示词（已冻结为 v1 正文）
│  ├─ prompts/{index,v1,v2}.ts  版本注册表；v1 只 re-export，v2 = v1 + 追加 3 条约束
│  ├─ schema.ts              输出校验（结构 + 来源白名单）
│  ├─ gate.ts                服务端禁用词闸门（否定词/对冲词处理）
│  ├─ forbidden-words.json   词表唯一来源，闸门与评测脚本共用
│  └─ cost.ts                价格表（带抄表日期与来源）+ 用量换算
├─ agent/                    Agent 层
│  ├─ runner.ts              主循环 + 四道护栏（6 轮 / 10 次 / 40k token / 120s）+ 降级
│  ├─ tools.ts               5 个数据工具（查不到就说查不到）
│  ├─ ask.ts                 ask_merchant：可问范围由白名单锁死
│  ├─ finish.ts              finish：交卷 schema（描述已挪到提示词省 token）
│  ├─ critic.ts              交卷前审校（打回最多 1 次）
│  ├─ draft.ts               把模型给的指标收敛成固定 4 张卡
│  ├─ session.ts             暂停会话（进程内存，TTL 10 分钟，上限 50）
│  ├─ prompt.ts              Agent 提示词：不塞任何数据，逼模型调工具
│  └─ types.ts               轨迹 / 用量 / 三态出口
├─ eval/                     Critic 审校评测
│  ├─ cases.ts               29 条（一半埋雷，一半干净含擦边球）
│  └─ run.ts                 检出率 / 误报率 / 准确率
├─ glossary.ts               名词表数据
├─ tone.ts                   4 档语义色（good / warn / bad / neutral）
└─ utils.ts                  cn() 等

mock/
industry.json  competitor.json  consumer.json  sources.json  merchant.json
（sources 是 5 个来源白名单，模型的 sourceIds 只能取这 5 个）

eval/                       评测资产（用例、rubric、多轮结果 CSV、badcase 归因）
docs/                       设计规范、UI 审核、本文件
```

---

## 四、明确不做

不做登录、支付、第三方平台数据 API 对接（行业基准、竞品动态、消费者调研全部是本地 mock）、自动投流执行、收益承诺、全行业全渠道 SaaS、微调与 MCP。

唯一的外部联网是诊断这一步的大模型接口（`lib/ai/client.ts`）。两条模型入口（`/api/diagnose` 单次版、`/api/agent` 多轮版）都遵守同一条降级约定：

```
超时 / 报错 / 不是合法 JSON / 结构校验不过 / 命中禁用词
  → 路由返回 ok:false（带错误原因）
    → 前端 setSource("rule") + setStatus("failed")
      → 渲染规则版（纯函数算的，永远可用），并把原因显示出来
```

也就是说：**功能不依赖模型**。规则版是保底，模型版是增强。

---

## 五、历史差异与未清理项

这一节记录「文档与代码曾经不一致」的地方，避免下次再滞后。

### 5.1 已完成的演进

| 旧结构（v1 文档记的） | 现结构 |
|---|---|
| 三栏：左输入 / 中报告 / 右溯源 | 三屏状态机；结果页左右并列（左画像摘要 / 右诊断结果）；溯源进抽屉 |
| 5 个 Tab 平铺 | Tab 全部取消，改为「摘要框 + 4 个入口卡 + 抽屉」 |
| 右栏常驻 `SourcePanel` | 移进 `evidence` 抽屉 |
| `StrategyList` 单独一张卡 | 策略合并进行动清单：每条动作带「为什么 / 预期作用」的展开区 |
| `SimulationRange` 单独一张卡 | 合并进 `BudgetPanel`，在 budget 抽屉里 |
| `SlotChat` 关键信息确认单独一块 | 合并进表单：`getMissingSlots` 只提示「还有 N 项待补」 |
| `DetailDrawer` | 由 `ResultDrawer` 取代（带焦点圈与焦点归还） |

### 5.2 未清理项（知道，暂时留着）

| 文件 | 状态 | 处理建议 |
|---|---|---|
| `components/detail-drawer.tsx` | 无任何引用 | 删；它还是 `ui/tabs` 的唯一引用者 |
| `components/diagnosis-hero.tsx` | 无任何引用 | 删 |
| `components/live-stats-bar.tsx` | 无任何引用 | 删 |
| `components/center/diagnosis-report.tsx` | 无任何引用 | 删 |
| `components/center/strategy-list.tsx.bak` | 已改名的备份 | 确认无需回滚后删 |
| `components/center/simulation-range.tsx.bak` | 同上 | 同上 |
| `components/left/profile-summary.tsx.bak` | 同上 | 同上 |
| `components/left/slot-chat.tsx.bak` | 同上 | 同上 |
| `components/ui/{progress,textarea,card,separator}.tsx` | 无任何引用 | 确认后删 |
| `app/api/dev-*`（4 个） | 开发/调试用 | **上线前必须删**，否则等于把调试接口暴露到公网 |

> 说明：`.bak` 文件不参与构建，但会让人误以为有两个实现。清理时先跑 `pnpm build` 确认没有动态引用，再删。
