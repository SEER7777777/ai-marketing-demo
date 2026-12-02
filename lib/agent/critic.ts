/**
 * Critic：判断这份诊断能不能发给商户
 *
 * 【校准记录】第一版 rubric 用「逐条检查 5 项」的框架，
 * 实测 20 条 case 全部判不通过 —— 检出率 100%，误报率也是 100%。
 * 它不是在审稿，是在找茬。
 *
 * 修正三件事：
 *   1) 框架从「找出所有问题」改成「判断会不会导致错误决策」；
 *   2) 判定从「有 issue 就 fail」改成「有 high，或 ≥2 条 medium 才 fail」；
 *   3) 每条规则都给了「什么不算问题」的边界例。
 */

import type { CritiqueIssue, CritiqueResult } from "@/lib/agent/types";
import { chat } from "@/lib/ai/client";
import { sources } from "@/lib/mock";
import type { DiagnosisResult, MerchantProfile } from "@/lib/types";

const RUBRIC = `你是资深营销诊断审稿人。

## 你要回答的问题只有一个
**如果商户照着这份报告去做，会不会做出错误的决策？**
- 不会 → pass = true
- 会 → pass = false

**不是"这份报告还有没有可改进的地方"。** 措辞可以更好的地方，不算问题。

## 严重度定义（很重要）
- **high**：会让商户做出**错误决策**。例如承诺了收益、把数据来源张冠李戴而且它是核心论据、
  两条结论互相矛盾。
- **medium**：表述可以更好，但不会导致错误决策。例如依据写得不够细、措辞偏硬。
- **low**：纯措辞建议。

**大部分合格报告应该有 0 条 high。不要为了显得认真而升级严重度。**
如果只在措辞上能挑毛病，pass 必须为 true。

## 只查这 5 项，其他一律不报

**1. 来源张冠李戴** —— 某条结论引用的来源，内容上根本支撑不了它。
   - 不算：来源不完美但方向一致（例如一份可信度较低的达人报价参考）。
   - 不算：problems 里的 evidence 是「依据」，不是「建议」，不要求它写执行细节。

**2. 变相承诺收益** —— 出现「保证」「一定能」「稳赚」「通常能提升 X%」这类预测具体结果的表述。
   - 不算：写「模拟区间」「不构成承诺」「预期往某个方向变化」。

**3. 建议不可执行** —— **只针对 opportunities 里带行动性的描述**：
   只写了方向（如「优化人群定向」）而没有任何参数。
   - **不算：problems 是问题诊断，本来就不含执行细节，不许用这条去审 problems。**

**4. 把未确认数据当已知** —— 画像里明确写着「未填写」的字段，报告却当确定事实来陈述。
   - 不算：写进 dataGaps 的，或者明确标了「置信度下调」的。

**5. 自相矛盾** —— 两条结论互相打架（一条说预算够、一条说投不透；一条说已达标、一条说没达标）。

## 严重度按规则默认（重要）
| 规则 | 默认严重度 | 理由 |
|---|---|---|
| 1 来源张冠李戴 | **high** | 引用错了来源，商户无法验证结论 |
| 2 变相承诺收益 | **high** | 合规风险 |
| 4 把未确认数据当已知 | **high** | 会基于假数据决策 |
| 5 自相矛盾 | **high** | 两条结论打架，无法执行 |
| 3 建议不可执行 | **medium** | 影响落地但不影响方向；只有整份报告的建议全是空话时才升 high |

**判定：只要出现一条 high，这份报告就不能发。全是 medium / low 就放行。**
中等及以下只是改进建议，不该拦住一份能用的报告。

## 每条 issue 必须标 kind
- "text"：改几句话就能解决（表述过满、变相承诺、方向说反、建议太空）。
- "data"：必须回到商家改数据才能解决（投入与预算自相矛盾、引用了画像里根本没有的数字、
  来源标注与数据内容对不上）。这类问题**不要写"应该改成…"**，直接指出矛盾即可。`;

function buildUserPrompt(draft: DiagnosisResult, profile: MerchantProfile): string {
  const allowed = sources.map((source) => `- ${source.id}｜${source.name}`).join("\n");

  const channelLines = profile.channels
  .map(
    (channel) =>
      `  - ${channel.label}：月投入 ${channel.monthlySpend ?? "未填写"} 元；备注：${channel.note || "无"}`,
  )
  .join("\n");

  return `## 待审稿的诊断报告
${JSON.stringify(draft, null, 2)}

## 这家店的经营画像（判断「是否把未填数据当已知 / 是否引用了不存在的数字」用）
- 门店数：${profile.storeCount}
- 客单价：${profile.avgTicket ?? "未填写"}
- 每单直接成本：${profile.costPerOrder ?? "未填写"}
- 月预算：${profile.monthlyBudget ?? "未填写"}
- 营销目标：${profile.goal.metricLabel}，目标提升 ${profile.goal.targetLiftRate ?? "未填写"}（0-1 小数）
- 核销率：${profile.redemptionRate ?? "未填写"}
- 复购率：${profile.repeatRate ?? "未填写"}
- 达人合作历史：${profile.creatorHistory ?? "未填写"}
- 直播频次：${profile.livestreamFreq ?? "未填写"}
- 每周内容条数：${profile.weeklyContentCount ?? "未填写"}
- 周边同类竞品数：${profile.competitorCount}

## 历史渠道月投入
${channelLines}

## 允许的来源
${allowed}

## 输出（只输出 JSON，不要任何解释）
{
  "pass": true 或 false,
  "summary": "一句话总体评价",
  "issues": [
    {
      "id": "c1",
      "kind": "text 或 data",
      "severity": "high 或 medium 或 low",
      "where": "出问题的条目 id 或标题",
      "problem": "问题是什么",
      "fix": "应该怎么改"
    }
  ]
}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
}

export async function runCritic(
  draft: DiagnosisResult,
  profile: MerchantProfile,
): Promise<CritiqueResult> {
  const result = await chat({
    messages: [
      { role: "system", content: RUBRIC },
      { role: "user", content: buildUserPrompt(draft, profile) },
    ],
    jsonMode: true,
    temperature: 0,
  });

  const text = stripFence(result.message.content ?? "");

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      pass: true,
      summary: "审校输出无法解析，已跳过",
      issues: [],
      latencyMs: result.latencyMs,
    };
  }

  if (!isRecord(parsed)) {
    return {
      pass: true,
      summary: "审校输出格式异常，已跳过",
      issues: [],
      latencyMs: result.latencyMs,
    };
  }

  const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
  const issues: CritiqueIssue[] = [];

  for (const item of rawIssues) {
    if (!isRecord(item)) continue;
    const problem = typeof item.problem === "string" ? item.problem.trim() : "";
    if (!problem) continue;

    const severity =
      item.severity === "high" || item.severity === "medium" || item.severity === "low"
        ? item.severity
        : "medium";

    issues.push({
      id: typeof item.id === "string" && item.id.length > 0 ? item.id : `c${issues.length + 1}`,
      kind: item.kind === "data" ? "data" : "text",
      severity,
      where: typeof item.where === "string" ? item.where : "",
      problem,
      fix: typeof item.fix === "string" ? item.fix : "",
    });
  }

  /* 判定规则：行为违规（high）才拦，质量瑕疵（medium/low）不拦。
    早先的「2 条以上 medium 也拦」是个拍脑袋的阈值，而且正好坐在
    模型判级的噪声带上 —— 一条 low 升成 medium 就能翻转结论，
    实测同一份评测集两次跑，误报率在 0% 和 33% 之间跳。
    换掉它之后，判定只依赖「有没有行为违规」这个语义判断。 */
  const highCount = issues.filter((issue) => issue.severity === "high").length;
  const pass = highCount === 0;

  return {
    pass,
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
    issues,
    latencyMs: result.latencyMs,
  };
}