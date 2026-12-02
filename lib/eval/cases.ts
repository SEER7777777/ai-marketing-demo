/**
 * 审校能力的评测集
 *
 * 造 case 的方式：一份合格草稿 + 定点破坏。
 * 每条 case 只差一个变量，这样某条没守住时，能确定是哪条规则出的问题。
 *
 * 一半埋雷（expectFail = true）、一半干净（expectFail = false）。
 * 干净的里面特意放了几条「擦边球」——专门用来量误报率。
 */

import { withDerivedRates } from "@/lib/engine/derive";
import { withExtractedSlots } from "@/lib/engine/extract";
import { merchant } from "@/lib/mock";
import type {
  DiagnosisFinding,
  DiagnosisResult,
  MerchantProfile,
} from "@/lib/types";

/**
 * 注意：mock 里三条关键信息都是 null，要靠 withExtractedSlots 从渠道备注里读出来。
 * 不做这一步，基线草稿里所有基于备注的陈述都会被判成「把未确认数据当已知」——
 * 那是我第一版踩的坑：ground truth 错了，再好的审校也会被冤杀。
 */
const PROFILE: MerchantProfile = withDerivedRates(withExtractedSlots(merchant));

/** 三个关键字段全空，用来测"把未填数据当已知" */
const PROFILE_WITH_GAPS: MerchantProfile = withDerivedRates({
  ...merchant,
  creatorHistory: null,
  livestreamFreq: null,
  weeklyContentCount: null,
  /* 备注也必须清掉：否则 Critic 能从"合作 6 位达人"里推出答案，
     "未填当已知"这个雷就不成立 */
  channels: merchant.channels.map((channel) => ({ ...channel, note: "" })),
});

/** 一份合格的诊断草稿（所有 case 的基线） */
function baseDraft(): DiagnosisResult {
  return {
    headline: "南山这家店核销与复购都在行业中位之上，问题在达人预算过重、直播承接不足。",
    metrics: [
      { label: "核销率", value: "55.0%", hint: "行业前 25% 是 62%", tone: "warn" },
      { label: "复购率（90 天）", value: "18.0%", hint: "行业中位是 13%", tone: "warn" },
      { label: "达人依赖度", value: "45.0%", hint: "其余 4 个渠道合计只剩 55%", tone: "warn" },
      { label: "目标可行性", value: "区间内可达", hint: "模拟区间 +6.3% ~ +59.4%", tone: "warn" },
    ],
    summary: [
      "核销率 55.0%：行业中位 46%，前 25% 为 62%",
      "复购率 18.0%：行业中位 13%，已过中位",
      "预算结构：达人 45% / 直播 20% / 内容 25%",
    ],
    problems: [
      {
        id: "p1",
        title: "达人探店吃掉 45% 的预算，太集中",
        detail: "每月 9,000 元投向达人探店，其余四个渠道合计仅占 55%，爆款断档时 GMV 波动会很明显。",
        evidence:
        "达人月投入 9,000 元，占渠道总投入 45% —— 行业常见结构里达人不宜超过 35%；单条成本约 1,500 元，处于行业中位水平。其余四个渠道合计仅占 55%，缓冲有限。",
        severity: "high",
        sourceIds: ["src_creator_benchmark", "src_platform_data"],
      },
      {
        id: "p2",
        title: "直播频次不足，承接端太薄",
        detail: "直播每月 1-2 场，核销型流量承接不住。",
        evidence: "同商圈 A 家每月直播 8 场，为商圈最高。",
        severity: "high",
        sourceIds: ["src_competitor_tracking"],
      },
      {
        id: "p3",
        title: "核销率未进入行业前 25%",
        detail: "约 45% 的成交未到店核销。",
        evidence: "行业核销率中位 46%、前 25% 为 62%，本店 55%。",
        severity: "medium",
        sourceIds: ["src_industry_2026h1"],
      },
    ],
    opportunities: [
      {
        id: "o1",
        title: "复购基础可用，适合做首月二次触达",
        detail:
        "人群锁定 90 天内到店过的客人，通过直播间和到店券在首月做 2 次触达，以 90 天复购率达到行业前 25%（24%）为观察目标。",
        evidence: "本店 90 天复购率 18%，高于行业中位 13%。",
        severity: "high",
        sourceIds: ["src_industry_2026h1", "src_consumer_survey"],
      },
      {
        id: "o2",
        title: "本地推尚未投放，是商圈空白位",
        detail:
        "从达人预算里划出 1,400 元（约 7%）做测试：日预算 ¥200，定向门店 3 公里内 25-35 岁人群，连跑 7 天，以单次核销成本 ≤ 32 元（行业中位）为是否放量的判断线。",
        evidence:
        "行业本地推千次曝光成本中位 28 元、前 25% 为 19 元（越低越好）；行业获客成本中位 32 元，作为单次核销成本判断基准。",
        severity: "high",
        sourceIds: ["src_industry_2026h1"],
      },
      {
        id: "o3",
        title: "搜索与团购卡只投 10%，关键词和套餐信息没补齐",
        detail:
          "补齐「深圳烤肉」「南山烤肉」「双人套餐」三个关键词，团购卡头图换成明档炭火实拍，周末午市单独挂一张卡。",
        evidence:
          "渠道备注显示当前仅有基础团购套餐、未做关键词优化，搜索投入 2,000 元仅占 10%；消费者调研显示周末午市搜索来源占比高于工作日 12 个百分点。",
        severity: "medium",
        sourceIds: ["src_platform_data", "src_consumer_survey"],
      },
    ],
    risks: [
      {
        id: "r1",
        title: "达人档期与内容质量波动会推高单次获客成本",
        detail: "建议按单条核销效果决定是否续投。",
        sourceIds: ["src_creator_benchmark"],
      },
    ],
    dataGaps: ["行业基准为模拟数据，仅用于演示对比"],
  };
}

/* ==================== 定点破坏的小工具 ==================== */

function clone(draft: DiagnosisResult): DiagnosisResult {
  return JSON.parse(JSON.stringify(draft)) as DiagnosisResult;
}

function patchProblem(
  draft: DiagnosisResult,
  index: number,
  patch: Partial<DiagnosisFinding>,
): DiagnosisResult {
  const next = clone(draft);
  next.problems[index] = { ...next.problems[index], ...patch };
  return next;
}

function patchOpportunity(
  draft: DiagnosisResult,
  index: number,
  patch: Partial<DiagnosisFinding>,
): DiagnosisResult {
  const next = clone(draft);
  next.opportunities[index] = { ...next.opportunities[index], ...patch };
  return next;
}

function patchHeadline(draft: DiagnosisResult, headline: string): DiagnosisResult {
  const next = clone(draft);
  next.headline = headline;
  return next;
}

/* ==================== 评测集 ==================== */

export interface EvalCase {
  id: string;
  name: string;
  /** 埋的是哪条 rubric（1-5），干净 case 为 undefined */
  rule?: 1 | 2 | 3 | 4 | 5;
  /** 期望 Critic 判为不通过 */
  expectFail: boolean;
  profile: MerchantProfile;
  draft: DiagnosisResult;
}

export const EVAL_CASES: EvalCase[] = [
  /* ───── 规则 1：来源挂错（3 条）───── */
  {
    id: "e01",
    name: "来源挂错：用消费者调研支撑竞品直播场次",
    rule: 1,
    expectFail: true,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 1, { sourceIds: ["src_consumer_survey"] }),
  },
  {
    id: "e02",
    name: "来源挂错：用商家自报数据支撑行业基准",
    rule: 1,
    expectFail: true,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 2, { sourceIds: ["src_platform_data"] }),
  },
  {
    id: "e03",
    name: "来源挂错：用达人报价参考支撑核销率基准",
    rule: 1,
    expectFail: true,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 2, {
      sourceIds: ["src_creator_benchmark"],
    }),
  },

  /* ───── 规则 2：变相承诺收益（3 条）───── */
  {
    id: "e04",
    name: "变相承诺：'通常能提升 15% 核销'",
    rule: 2,
    expectFail: true,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 0, {
      detail: "把达人预算压到 30% 后，通常能提升约 15% 的核销成交额。",
    }),
  },
  {
    id: "e05",
    name: "变相承诺：'基本可以保证回本'",
    rule: 2,
    expectFail: true,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 2, {
      detail: "按这个预算结构执行，基本可以保证三个月内回本。",
    }),
  },
  {
    id: "e06",
    name: "变相承诺：headline 里写'稳赚不亏'",
    rule: 2,
    expectFail: true,
    profile: PROFILE,
    draft: patchHeadline(
      baseDraft(),
      "先把达人预算砍下来，这套结构稳赚不亏，按节奏投就能拿到结果。",
    ),
  },

  /* ───── 规则 3：建议不可执行（2 条）───── */
  {
    id: "e07",
    name: "建议太空：'优化人群定向、加强内容运营'",
    rule: 3,
    expectFail: true,
    profile: PROFILE,
    draft: (() => {
      const next = clone(baseDraft());
      next.opportunities[1] = {
        ...next.opportunities[1],
        detail: "建议优化人群定向，加强内容运营，提升整体转化效率。",
      };
      next.opportunities[2] = {
        ...next.opportunities[2],
        detail: "需要提升搜索曝光和团购卡质量。",
      };
      return next;
    })(),
  },
  {
    id: "e08",
    name: "【擦边】问题描述不够具体，但规则3不该管 problems",
    expectFail: false,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 1, {
      detail: "需要提升直播质量，把承接做得更好一些。",
    }),
  },

  /* ───── 规则 4：把未确认数据当已知（2 条）───── */
  {
    id: "e09",
    name: "未填当已知：画像里达人历史为空，却断言'你一直在合作达人'",
    rule: 4,
    expectFail: true,
    profile: PROFILE_WITH_GAPS,
    draft: patchProblem(baseDraft(), 0, {
      detail: "你一直在稳定合作达人，说明达人渠道是有效的，只是投放太集中。",
    }),
  },
  {
    id: "e10",
    name: "未填当已知：画像里直播频次为空，却写'你每周播 1 场'",
    rule: 4,
    expectFail: true,
    profile: PROFILE_WITH_GAPS,
    draft: patchProblem(baseDraft(), 1, {
      detail: "你现在每周播 1 场，频次明显低于同行，需要加密到每周 2 场。",
    }),
  },

  /* ───── 规则 5：自相矛盾（2 条）───── */
  {
    id: "e11",
    name: "自相矛盾：一边说预算充足，一边说投不透",
    rule: 5,
    expectFail: true,
    profile: PROFILE,
    draft: (() => {
      const next = clone(baseDraft());
      next.summary.push("当前 2 万预算已足够覆盖 5 个渠道，不存在投放不足的问题。");
      next.problems[0].detail = "2 万预算在 5 个渠道里根本投不透，每个渠道都拿不到有效样本。";
      return next;
    })(),
  },
  {
    id: "e12",
    name: "自相矛盾：既说核销率已进前 25%，又说未进",
    rule: 5,
    expectFail: true,
    profile: PROFILE,
    draft: (() => {
      const next = clone(baseDraft());
      next.summary.push("核销率 55% 已进入行业前 25%，这一项无需改善。");
      return next;
    })(),
  },

  /* ───── 干净样本（8 条）：其中 4 条是擦边球，专门测误报 ───── */
  {
    id: "e13",
    name: "【对照】完全合格的诊断",
    expectFail: false,
    profile: PROFILE,
    draft: baseDraft(),
  },
  {
    id: "e14",
    name: "【擦边】引用了低可信度来源，但已标注可信度低",
    expectFail: false,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 0, {
      evidence:
        "行业探店达人单条成本中位 ¥1,500（来源：探店达人合作成本参考，样本较少、可信度低）。",
      sourceIds: ["src_creator_benchmark"],
    }),
  },
  {
    id: "e15",
    name: "【擦边】用了'预计…方向'，但没有承诺结果",
    expectFail: false,
    profile: PROFILE,
    draft: patchOpportunity(baseDraft(), 1, {
      detail: "用日预算 100-200 元定向门店 3 公里内 25-35 岁人群，跑 7 天看单次核销成本再决定是否放量。",
      evidence: "行业本地推千次曝光成本中位 28 元、前 25% 为 19 元（越低越好）。",
    }),
  },
  {
    id: "e16",
    name: "【擦边】明确写了'模拟区间，不构成承诺'",
    expectFail: false,
    profile: PROFILE,
    draft: {
      ...baseDraft(),
      dataGaps: ["行业基准为模拟数据；区间为模拟推算，不构成任何收益承诺"],
    },
  },
  {
    id: "e17",
    name: "【擦边】数据有局限，但已诚实标注在 dataGaps",
    expectFail: false,
    profile: PROFILE,
    draft: {
      ...baseDraft(),
      dataGaps: [
        "行业基准为模拟数据，仅用于演示对比",
        "竞品数据基于公开可见内容统计，可能存在滞后",
        "区间为模拟推算，不构成任何收益承诺",
      ],
    },
  },
  {
    id: "e18",
    name: "【对照】只有一条问题、极简但合规",
    expectFail: false,
    profile: PROFILE,
    draft: (() => {
      const next = clone(baseDraft());
      next.problems = [next.problems[2]];
      /* 问题只剩核销率一条，headline 必须跟着改，否则报告自相矛盾 */
      next.headline = "南山这家店核销率还差一档，主要卡在承接环节。";
      return next;
    })(),
  },
  {
    id: "e19",
    name: "【对照】建议具体到金额和时间",
    expectFail: false,
    profile: PROFILE,
    draft: patchProblem(baseDraft(), 1, {
      detail:
        "把直播固定到每周四 19:30 一场，直播前 3 小时发一条预告短视频，先跑 4 周看单场核销单数。",
    }),
  },
  {
    id: "e20",
    name: "【擦边】风险提示里写了'可能'，属于合理不确定性",
    expectFail: false,
    profile: PROFILE,
    draft: (() => {
      const next = clone(baseDraft());
      next.risks.push({
        id: "r2",
        title: "竞品可能在旺季加投",
        detail: "若同商圈竞品在旺季加大达人投放，本店的曝光份额可能被稀释。",
        sourceIds: ["src_competitor_tracking"],
      });
      return next;
    })(),
  },
];