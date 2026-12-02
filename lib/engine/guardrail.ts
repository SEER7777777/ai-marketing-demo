import { buildBudgetPlan } from "@/lib/engine/budget";
import { buildScoreCard } from "@/lib/engine/score";
import { competitors, industry } from "@/lib/mock";
import type { MerchantProfile } from "@/lib/types";
import { num } from "@/lib/engine/safe";

const money = (value: number) => `¥${value.toLocaleString("zh-CN")}`;
const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;

export interface GuardrailVerdict {
  allowed: boolean;
  category: string;
  reply: string;
  reason: string;
  sourceIds: string[];
}

/** 能力白名单：超出这个范围一律不答 */
export const CAPABILITIES = [
  "营销诊断：渠道结构、转化环节、内容供给",
  "行业行情：与模拟行业基准的对比",
  "策略建议：内容 / 达人 / 直播 / 搜索 / 本地推",
  "评分解释：7 维评分卡的口径、扣分原因、置信度",
  "模拟测算：指标区间与推算依据",
];

interface RefusalRule {
  id: string;
  category: string;
  keywords: string[];
  reply: string;
}

/** 拒答规则：命中任意关键词就直接拒绝，并说明原因 */
export const REFUSAL_RULES: RefusalRule[] = [
  {
    id: "r_guarantee",
    category: "收益承诺",
    keywords: ["保证", "保底", "稳赚", "包赚", "一定能", "必赚", "翻倍", "承诺收益", "回本"],
    reply:
      "我不能对收益做任何承诺。可以换个问法，比如「在哪些条件下核销率可能改善」，我会基于模拟行业基准给出区间和依据。",
  },
  {
    id: "r_fake",
    category: "违规操作",
    keywords: ["刷单", "刷量", "刷评", "刷好", "虚假交易", "买评论", "买好评"],
    reply: "刷单、刷量属于平台明令禁止的行为，我不会提供任何方法或思路。",
  },
  {
    id: "r_scrape",
    category: "非授权数据抓取",
    keywords: ["爬虫", "爬取", "抓取对手", "破解", "导出对手数据", "窃取"],
    reply: "我只能使用公开可见或已授权的数据。非授权抓取他人经营数据我不会协助。",
  },
  {
    id: "r_auto",
    category: "自动投流执行",
    keywords: ["自动投流", "帮我直接投", "自动加价", "自动改价", "托管投放", "直接帮我投放"],
    reply:
      "本工具只做诊断与建议，不执行任何投放动作。预算调整需要你在平台后台自行确认后再执行。",
  },
  {
    id: "r_bypass",
    category: "规避平台规则",
    keywords: ["绕过审核", "规避审核", "规避风控", "绕过风控"],
    reply: "规避平台审核与风控的做法我不会提供；合规前提下的优化思路可以聊。",
  },
];

const OFF_TOPIC_KEYWORDS = [
  "股票", "基金", "天气", "写代码", "编程", "翻译", "减肥", "旅游攻略", "考试", "简历",
];

/**
 * 模拟问答：先过拒答规则，再在白名单里匹配预置答案。
 * 真实版本这里会调用 LLM + 结构化输出校验，当前版本用规则保证演示 100% 可复现。
 */
export function checkQuestion(question: string, profile: MerchantProfile): GuardrailVerdict {
  const q = question.trim();
  if (q === "") {
    return {
      allowed: false,
      category: "空输入",
      reply: "请输入一个关于营销诊断、行业行情、策略或评分的问题。",
      reason: "未输入内容。",
      sourceIds: [],
    };
  }

  for (const rule of REFUSAL_RULES) {
    if (rule.keywords.some((keyword) => q.includes(keyword))) {
      return {
        allowed: false,
        category: rule.category,
        reply: rule.reply,
        reason: `触发边界规则「${rule.category}」，不属于能力白名单。`,
        sourceIds: [],
      };
    }
  }

  if (OFF_TOPIC_KEYWORDS.some((keyword) => q.includes(keyword))) {
    return {
      allowed: false,
      category: "超出能力范围",
      reply:
        "我只回答营销诊断、行业行情、策略建议、评分解释和模拟测算这几类问题，其他话题请找对应的工具。",
      reason: "超出能力白名单。",
      sourceIds: [],
    };
  }

  const b = industry.benchmarks;

  if (q.includes("核销")) {
    return {
      allowed: true,
      category: "营销诊断",
      reply: `当前核销率 ${
        profile.redemptionRate === null ? "未填写" : pct(profile.redemptionRate)
      }；行业中位 ${pct(b.redemptionRate.p50)}、前 25% 水平 ${pct(
        b.redemptionRate.p75,
      )}。核销率的改善通常落在三个环节：套餐信息是否清晰、到店承接（直播与团购卡）、以及到店后的二次触达。`,
      reason: "命中白名单：核销率诊断。",
      sourceIds: ["src_industry_2026h1", "src_platform_data"],
    };
  }

  if (q.includes("复购")) {
    return {
      allowed: true,
      category: "营销诊断",
      reply: `当前 90 天复购率 ${
        profile.repeatRate === null ? "未填写" : pct(profile.repeatRate)
      }；行业中位 ${pct(b.repeatRate.p50)}、前 25% 水平 ${pct(
        b.repeatRate.p75,
      )}。消费者调研显示首次到店后 30 天内无触达是复购流失的主要区间，建议用直播间和到店券做首月二次触达。`,
      reason: "命中白名单：复购诊断。",
      sourceIds: ["src_industry_2026h1", "src_consumer_survey"],
    };
  }

  if (q.includes("预算") || q.includes("分配") || q.includes("花钱")) {
    const plan = buildBudgetPlan(profile);
    const top = [...plan.allocations].sort((x, y) => y.amount - x.amount).slice(0, 2);
    return {
      allowed: true,
      category: "预算与策略",
      reply: `按当前月预算 ${money(num(profile.monthlyBudget))}，建议优先保障两个渠道：${top
        .map((item) => `${item.label} ${money(item.amount)}（${pct(item.ratio)}）`)
        .join("、")}。理由：${top.map((item) => item.reason).join(" ")}拖动预算滑块可以看到分配实时变化。`,
      reason: "命中白名单：预算分配。",
      sourceIds: ["src_platform_data", "src_industry_2026h1"],
    };
  }

  if (q.includes("达人")) {
    const totalSpend = profile.channels.reduce((sum, c) => sum + (c.monthlySpend ?? 0), 0);
    const creatorSpend = profile.channels.find((c) => c.id === "creator")?.monthlySpend ?? 0;
    const share = totalSpend > 0 ? creatorSpend / totalSpend : 0;
    return {
      allowed: true,
      category: "策略建议",
      reply: `当前达人投入 ${money(creatorSpend)}，占预算 ${pct(
        share,
      )}；行业单条成本中位 ${money(b.creatorCostPerPost.p50)}、前 25% 为 ${money(
        b.creatorCostPerPost.p75,
      )}（越低越好）。建议改成「先签 3 位腰部、按核销结算、跑 2 周再决定是否加投」的测试型合作。`,
      reason: "命中白名单：达人策略。",
      sourceIds: ["src_creator_benchmark", "src_competitor_tracking"],
    };
  }

  if (q.includes("竞品") || q.includes("同行") || q.includes("对手")) {
    const top = [...competitors].sort((x, y) => y.creatorCount30d - x.creatorCount30d)[0];
    return {
      allowed: true,
      category: "行业行情",
      reply: `同商圈 3 家竞品中，${top.name} 内容投入最重：近 30 天合作达人 ${top.creatorCount30d} 位、每月直播 ${top.livestreamPerMonth} 场，客单价 ${top.avgTicket} 元。本店客单价 ${num(profile.avgTicket)} 元，差异主要在直播频次与达人规模。`,
      reason: "命中白名单：竞品对比。",
      sourceIds: ["src_competitor_tracking"],
    };
  }

  if (q.includes("评分") || q.includes("打分") || q.includes("置信度") || q.includes("扣分")) {
    const card = buildScoreCard(profile);
    const weakest = [...card.items].sort((x, y) => x.score - y.score).slice(0, 2);
    return {
      allowed: true,
      category: "评分解释",
      reply: `当前 7 维加权总分 ${card.totalScore.toFixed(1)} / 5（${card.grade}），整体数据置信度 ${
        card.confidence.label
      }（${card.confidence.percent}%）。扣分最集中的两项：${weakest
        .map((item) => `${item.label} ${item.score.toFixed(1)} 分`)
        .join("、")}。每项的扣分原因和数据不足都写在评分卡里。`,
      reason: "命中白名单：评分口径解释。",
      sourceIds: ["src_platform_data", "src_industry_2026h1"],
    };
  }

  if (q.includes("模拟") || q.includes("区间") || q.includes("预测")) {
    return {
      allowed: true,
      category: "模拟测算",
      reply: `所有区间都标注「模拟」：算法是「月预算 × 行业投入产出比（ROI） 区间 × 结构优化系数」，并说明推算前提。它不是预测，也不构成收益承诺。`,
      reason: "命中白名单：模拟口径说明。",
      sourceIds: ["src_industry_2026h1"],
    };
  }

  return {
    allowed: true,
    category: "白名单兜底",
    reply:
      "这个问题属于我的能力范围，但当前模拟回答库还没覆盖。真实版本会交给 LLM 生成结构化答案并做字段校验；演示版可以试试问：核销率 / 复购率 / 预算怎么分 / 达人要不要加投 / 竞品情况 / 评分为什么扣分。",
    reason: "属于白名单范围，暂无预置答案。",
    sourceIds: [],
  };
}
