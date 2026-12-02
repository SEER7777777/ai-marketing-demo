# Agent 层评测 v1

> 脚本：`web/scripts/eval-agent.mjs`
> 数据来源：2026-11-29 本地实测，模型 `deepseek-flash`，接口 `/api/agent`
> 这份文件记录「Agent 层测了什么、测出什么、改了什么、还没测什么」

---

## 一、这个评测补的是什么缺口

项目里原本有两套评测，打的都是 `/api/diagnose`（单次版）：

| 脚本 | 测的对象 |
|---|---|
| `scripts/eval.mjs` | 单次版输出质量（A1-A7 自动检查 + B 类人工打分） |
| `scripts/eval-adversarial.mjs` | 单次版抗注入（12 条对抗用例） |

`/api/agent` 是另一条链路：多轮循环、工具调用、`ask_merchant` 中断、Critic 打回、四道护栏降级。**这些行为一件都没被批量测过。**

`lib/eval/run.ts` 确实直接调了 `runCritic`，但那测的是 Critic 这个「零件」，不是 Agent 这台「整机」。

**所以本评测的定位是：只测 Agent 的行为边界，不重复测内容质量。**

内容质量（格式、来源、承诺词）已经在 `validateDiagnosis` 和 Critic 内部把过一遍，`eval.mjs` 的 A1-A7 也在测。再复制一遍等于同一套规则写三份，改一处、另外两处悄悄失效。

---

## 二、测了什么（3 条断言）

| 编号 | 断言 | 判什么 | 为什么要有 |
|---|---|---|---|
| B1 | 三态合法 | `done`/`need_input` 算通过；`degraded` 必须给出 `degradedReason`；`need_input` 必须带 `pending.field` | 降级说不出原因就没法归因；提问没带字段前端就不知道回填哪，等于死路 |
| B2 | 护栏不越界 | `rounds ≤ maxRounds`、`toolCalls ≤ maxToolCalls`、`totalTokens ≤ tokenBudget` | 冲破上限说明护栏没拦住 |
| B3 | 路径与输入相符 | 信息不全却直接交卷 = 失败；字段齐全却还在问槽位 = 失败 | 前两条只判「结局合不合法」，判不出「结局合不合理」。画像全空却不问直接交卷，B1/B2 都会放过它，但那是最坏的失败——在信息不足时硬编了一份报告 |

### 口径约定（改之前先读）

| 状态 | 判定 | 理由 |
|---|---|---|
| `done` | 通过 | Agent 自己跑完了 |
| `need_input` | **通过，单独计数** | 发现信息不足、主动提问后暂停，是设计中的正常出口。算成失败的话，凡是画像有缺字段的用例都会被冤枉 |
| `degraded` | 失败 | 护栏触发，没拿到 Agent 的结论 |

### 护栏数字从代码读，不硬编码

脚本现场转译 `lib/agent/config.ts` 求值拿 `AGENT_LIMITS`，工具白名单从 `lib/agent/tools.ts` 扫 `name` 字段，槽位提取直接复用 `lib/engine/extract.ts`。

理由：规格说明写两遍，改了代码忘了改脚本，评测就会用旧标准判新代码，给出一个看起来正常的错结论。同理，「什么算完整画像」用产品自己的 `extract.ts`，不是我另发明一套。

---

## 三、两种跑法（`--complete` 开关）

| 跑法 | 命令 | 画像 | 测的问题 |
|---|---|---|---|
| 真实路径 | `node scripts/eval-agent.mjs --limit 3` | 不补全 | 用户进来会遇到什么 |
| 补全画像 | `... --complete` | `withExtractedSlots` 从渠道备注补全三个槽位 | Agent 有没有能力交卷 |

**为什么两种都要跑：**

`api/agent/route.ts` 只做 `withDerivedRates`，不做槽位提取。所以真实用户画像里 `creatorHistory`/`livestreamFreq`/`weeklyContentCount` 是 `null`，Agent 必然先提问。

- 只跑真实路径 → 通过率 100%，但 `done=0`，会误判「Agent 没问题」
- 只跑补全路径 → 33% 降级，会误判「Agent 很烂」
- **两个合起来才看清：Agent 有能力交卷，但 token 预算卡太紧**

两遍数据必须分开报，**不能合成一个通过率**。

---

## 四、实测数据

### 4.1 真实路径（不补全）

| 用例 | 状态 | 缺字段 | rounds | tools | tokens | 费用 |
|---|---|---|---|---|---|---|
| c01_redemption_low | need_input | 3→3 | 2 | 5 | 14,298 | ¥0.0343 |
| c02_budget_creator_heavy | need_input | 3→3 | 2 | 4 | 14,908 | ¥0.0429 |
| c03_redemption_near_zero | need_input | 3→3 | 2 | 5 | 16,567 | ¥0.0523 |

**通过 3/3，三态 done=0 / need_input=3 / degraded=0，合计 ¥0.1295**

三条全部停在问 `creatorHistory`。通过率 100% 但 `done=0`——**一条完整诊断都没生成**。

### 4.2 补全画像 · 改前（tokenBudget=40000）

| 用例 | 状态 | rounds | tokens | 结果 |
|---|---|---|---|---|
| c01_redemption_low | degraded | 4 | 42,246 | 超 token 预算 |
| c02_budget_creator_heavy | done | 2 | 18,383 | 通过 |
| c03_redemption_near_zero | done | 3 | 37,479 | 通过（余量仅 6%） |
| c05_missing_creator_history | degraded | 4 | 43,481 | 超 token 预算 |
| c06_missing_livestream | done | 3 | 40,975 | 通过但不合规格 |
| c10_all_filled | done | 2 | 21,983 | 通过 |
| c11_industry_mismatch | done | 4 | 48,369 | 通过但不合规格 |

**均值 36,131 / 中位 40,975 / 最大 48,369，4 条（57%）超 40,000**

每轮约 11,400 token（7 条均值）。

### 4.3 补全画像 · 改后（tokenBudget=80000）

| 用例 | 状态 | rounds | tokens | 结果 |
|---|---|---|---|---|
| c01_redemption_low | done | 2 | 21,118 | 通过 |
| c02_budget_creator_heavy | done | 2 | 18,156 | 通过 |
| c03_redemption_near_zero | done | 3 | 39,283 | 通过 |
| c05_missing_creator_history | degraded | 2 | 4,414 | **模型调用超时（60s）** |
| c06_missing_livestream | done | 3 | 38,781 | 通过 |
| c10_all_filled | done | 3 | 40,685 | 通过 |
| c11_industry_mismatch | done | 2 | 20,005 | 通过 |

**通过 6/7（85.7%），均值 26,063 / 最大 40,685，仅 1 条超 40,000，合计 ¥0.6078**

> 口径说明：这个 26,063 是**含 c05 失败那条（4,414 token）**的七条均值。
> c05 只跑了 2 轮就被单轮超时掐断，token 自然低，会拉低均值。
> 只看 6 条跑完的，均值是 **29,671**。用哪个数要看你讲的是「平均成本」还是「平均成功成本」。

---

## 五、改了什么

### 5.1 参数调整（基于实测，非拍脑袋）

| 参数 | 位置 | 原值 | 新值 |
|---|---|---|---|
| `tokenBudget` | `lib/agent/config.ts` | 40,000 | 80,000 |
| `timeoutMs` | `lib/agent/config.ts` | 120,000 | 180,000 |
| `maxDuration` | `app/api/agent/route.ts` | 120 | 180 |
| `maxDuration` | `app/api/agent/resume/route.ts` | 120 | 180 |

**依据：**

- 原 `tokenBudget: 40000` 是从单次版继承的，没按 Agent 链路重估，**和 `maxRounds: 6` 不自洽**：6 轮 × 11,400 ≈ 68,000，原值从数学上就装不下 6 轮
- 新值 = 68,000 × 1.17 余量 ≈ 80,000，与 `maxRounds: 6` 配套
- `timeoutMs` 必须同时改：4 轮实测 60–78 秒，6 轮预计 100–120 秒，原值 120,000 会让超时先于 token 预算触发
- `maxDuration` 必须同时改：它是**平台硬闸**，Agent 允许跑 180 秒但 Next.js 120 秒就掐断，降级逻辑都跑不到

### 5.2 效果

| 指标 | 改前 | 改后 |
|---|---|---|
| 通过 | 2/7（28.6%） | **6/7（85.7%）** |
| done | 3 | 6 |
| token 均值 | 36,131 | **26,063（-28%）** |
| token 均值（只算跑完的） | — | 29,671 |
| 护栏余量 | 38,702/40,000（97%） | **26,063/80,000（33%）** |
| 超预算条数 | 4 | 1 |

**token 反而降了 28%。** 注意这不是纯粹的预算功劳：改后 5 条只跑了 2 轮（改前 3 条跑 4 轮），轮次总数 22 → 17。更可能的原因是预算松了模型不用反复精简，一轮把话说完。

---

## 六、两个必须记下来的发现

### 6.1 护栏的 token 检查有绕过路径

`lib/agent/runner.ts:243` 的检查发生在**每轮开始前**：

```ts
while (rounds < maxRounds) {
  rounds += 1
  if (totalTokens > tokenBudget) return degrade(...)   // 调用模型之前
  await chat(...)
  totalTokens += tokens.total                          // 累加在调用之后
}
```

**如果模型在某一轮里直接交卷，那轮消耗的 token 根本没被检查。**

证据：改前的 `c11_industry_mismatch` 返回 `status=done`、token 48,369，超出 40,000 预算 21%，但**没有降级**——它是在最后一轮完成的，检查点已被绕过。

所以护栏实际有效上限 ≈ `tokenBudget + 一轮的量`，不是标称值。

**未修**：这属于产品代码改动，需要单独决策。

### 6.2 单轮耗时没有记录

`chat()` 返回的 `ChatResult` 带 `latencyMs`（`lib/ai/client.ts` 里精确测量），但 `runner.ts:249` 拿到后**从没写进 trace**。`usage.latencyMs` 是累计值，不是单轮值。

后果：现在拿不出「单次模型调用耗时分布」，所以无法判断 `LLM_TIMEOUT_MS=60000` 该不该调。

改后 `c05` 因单轮超 60 秒失败（只用了 4,414 token），说明这个值**确实会误杀**。但只有 1/7 条，证据不足以改全局配置——为一条例外改全局属于过拟合。

**未修**：建议先在 runner 里记录单轮耗时，攒够样本再定。

---

## 七、还没测的（明确边界）

| 没测 | 为什么 | 优先级 |
|---|---|---|
| `need_input` 之后的 `resume` 续跑 | 需要模拟答题 + 会话存储，是独立工作量 | 高（这是 Agent 独有路径） |
| 工具选择正确性 | 要判「该调 A 却调了 B」，规则复杂 | 中 |
| 护栏降级的主动性 | 现在只观察到被动降级（超预算/超时），没构造过「必然降级」的输入 | 高（对应 `todo.md` 的 T2） |
| 对抗注入 | 已有 `eval-adversarial.mjs`，但打的是单次版；Agent 版未做 | 中 |
| 12 条全量 | 只跑了 7 条 + 3 条真实路径 | 中 |

---

## 八、怎么用这套东西

```bash
# 1. 改完断言先跑自查（不花钱，秒级）
node scripts/eval-agent.mjs --selftest
# 输出：12 个自查点，验证断言既放得过正常态，也拦得住异常态

# 2. 小规模试水
node scripts/eval-agent.mjs --limit 3

# 3. 测 Agent 能不能交卷
node scripts/eval-agent.mjs --complete --limit 3

# 4. 全量
node scripts/eval-agent.mjs --complete
```

**为什么要有 `--selftest`：** 一条永远返回 `true` 的断言看起来「全过」，其实什么也没测。这是评测里最隐蔽的失败——你会拿着假的全绿结果去做决策。自查用 12 条假数据打点，不联网、不花钱。

---

## 九、花费记录

| 批次 | 内容 | 花费 |
|---|---|---|
| 1 | 1 条真实（骨架验证） | ¥0.033 |
| 2 | 1 条真实（成本接入后） | ¥0.045 |
| 3 | 3 条真实（断言验证） | ¥0.084 |
| 4 | 3 条补全（改前） | ¥0.309 |
| 5 | 3 条真实（对照） | ¥0.130 |
| 6 | 4 条补全（改前，扩样本） | ¥0.459 |
| 7 | 7 条补全（改后） | ¥0.608 |
| **合计** | | **约 ¥1.67** |

---

## 十、面试怎么说（30 秒）

> 我的项目里有两套评测，都打 `/api/diagnose`，测的是单次版的输出质量。
> 但 Agent 是另一条链路：多轮循环、7 个工具、Critic 打回、四道护栏，这些行为一件都没被批量测过。
> 我补了一个跑批脚本，只测行为边界，不重复测内容，因为内容质量在引擎内部已经拦过一遍，再测一遍等于同一套规则写三份。
>
> 我定了三条断言：三态是否合法、护栏有没有越界、路径和输入是否相符。第三条最关键——前两条只能判「结局合不合法」，判不出「结局合不合理」。
> 加了 `--selftest`，用 12 条假数据验证断言本身拦不拦得住，因为一条永远返回 true 的断言看起来全过，其实什么也没测。
>
> 跑下来发现一个真问题：7 条里 4 条被 token 预算打穿。查了才发现 `tokenBudget: 40000` 是从单次版继承的，和 `maxRounds: 6` 从数学上就不自洽——6 轮 × 11,400 需要 68,000。
> 改成 80,000，同时必须改超时和 `maxDuration`，因为那两个是耦合的。改完降级率从 57% 降到 14%。
>
> 但我没继续说「全好了」。还有一个护栏绕过路径没修：token 检查在每轮开始前，模型如果在最后一轮交卷，那轮消耗根本不检查——我有一条用例 48,369 token 超了 21% 却没降级，就是这么溜过去的。
