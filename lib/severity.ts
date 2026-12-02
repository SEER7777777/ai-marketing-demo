/**
 * 严重度（severity）的唯一事实源
 *
 * 【这个文件为什么存在】
 * 改之前，全站有两个叫 SEVERITY_ORDER 的常量，方向还是相反的：
 *   - lib/engine/diagnose.ts 第 14 行：high = 3 / medium = 2 / low = 1，用于降序排序
 *   - components/result/summary-grid.tsx 第 32 行：high = 0 / medium = 1 / low = 2，用于升序排序
 * 两处各自都能跑对，但名字一样、含义相反。以后谁想改排序，只看名字不看比较方向，
 * 十有八九会写反 —— 而且写反不会报错，只会让最不严重的问题排到最前面。
 *
 * 现在：档次数字只定义一次（这里），排序方向用有名字的比较函数表达，
 * 调用方不再需要自己记住「我该用 y-x 还是 x-y」。
 *
 * 【另一个存在原因：三条路径各说各话】
 * 规则版（diagnose.ts）是人工拍档，模型版（prompt）只拿到「可填哪三个值」却不知道
 * 什么情况算 high，审校版（agent/critic.ts）的 high 又表示「踩红线」。
 * 三者同名不同义。下面 SEVERITY_CRITERIA 把「业务严重度」的口径写成文字，
 * 供后续 prompt 引用（v3 追加用），保证人和模型按同一把尺子判断。
 */

import type { BenchmarkPair, Severity } from "@/lib/types";

/**
 * 档位 → 数值。数字越大越严重。
 *
 * 只有这一个方向。需要「最严重的排前面」就调用 compareSeverityDesc，
 * 需要「最轻的排前面」（目前没有真实场景）再另加，不要在校验现场临时写反方向。
 */
export const SEVERITY_RANK: Record<Severity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/** 三档的固定顺序（从严重到轻），凡是需要「遍历所有档位」的地方都用它 */
export const SEVERITY_LEVELS: Severity[] = ["high", "medium", "low"];

/**
 * 排序比较函数：严重度高的排前面。
 *
 * 用法：list.sort(compareSeverityDescBy((item) => item.severity))
 *
 * @returns 负数表示 a 应该排在 b 前面
 */
export function compareSeverityDesc(a: Severity, b: Severity): number {
  return SEVERITY_RANK[b] - SEVERITY_RANK[a];
}

/** 按某个字段取 severity 再比较的便捷版本，配合 Array.prototype.sort 使用 */
export function compareSeverityDescBy<T>(getSeverity: (item: T) => Severity) {
  return (a: T, b: T): number => compareSeverityDesc(getSeverity(a), getSeverity(b));
}

/**
 * 按严重度取前 n 条。
 *
 * ⚠ 两个已知性质，调用方必须知道，不要误以为它是「最重要的 n 条」：
 *
 *   1) 同档之间保持传入顺序。这不是 bug —— Array.prototype.sort 是稳定排序，
 *      同一档位（比如两条 high）比较结果是 0，原顺序原样保留。
 *      所以「两条 high 谁在前」取决于调用方构造数组的顺序（即代码里 push 的先后），
 *      跟业务重要性无关。想让同档也有明确先后，需要在这里补第二排序键
 *      （例如偏离行业中位的幅度），而不是在调用方调整 push 顺序 —— 那种做法
 *      改起来无声无息，review 时也看不出来。
 *
 *   2) 条数不足 n 时不会补位。候选池只有 2 条就返回 2 条，
 *      页面会显示 2 条而不是 3 条。这是有意的：宁可少显示，也不拿低严重度的
 *      条目凑数充当「Top3」。
 *
 * @param list 候选池（不会被修改，内部先复制一份）
 * @param n    最多取几条
 */
export function topBySeverity<T extends { severity: Severity }>(list: readonly T[], n: number): T[] {
  return [...list].sort(compareSeverityDescBy((item) => item.severity)).slice(0, n);
}

/* ============================================================
   业务口径（文字定义，供人读和供 prompt 引用）
   ============================================================ */

/**
 * 三档的业务含义。
 *
 * 基准数据来自 mock/industry.json 的 p50（行业中位）与 p75（前 25% 水平）。
 * 判断单位统一是「偏离行业基准的程度」，不是「金额大小」——
 * 因为同样差 10 个百分点的核销率，对大店和小店的可挽回金额完全不同，
 * 用金额定档会让小店的严重问题永远升不到 high。
 */
export const SEVERITY_CRITERIA: Record<Severity, string> = {
  high: "指标已经低于行业中位（p50），或结构性问题正在直接漏钱。必须本月内动手，否则目标不可能达成。同档并列时按「可挽回金额」从大到小排。",
  medium:
    "指标在行业中位（p50）与前 25%（p75）之间，问题真实存在但还有缓冲期。可以排在下个月处理，不影响本月目标。",
  low: "指标已达到或超过前 25%（p75），只是相对头部还有优化空间。属于锦上添花，不列为必须动作。",
};

/**
 * 落地成可判断的数字阈值，供引擎和 prompt 共用。
 *
 * 以核销率为范例（当前 industry.json：p50 = 0.46，p75 = 0.62）：
 *   < p50        → high
 *   p50 ~ p75    → medium
 *   ≥ p75        → low（不列为问题）
 *
 * ⚠ 现状提醒：lib/engine/diagnose.ts 里的 severity 目前仍是手写字面量
 *   （核销率一律 medium，不随数值变化 —— 55% 和 20% 同档）。
 *   本文件定义的是「应该怎么分」，两者尚未对齐，对齐属于后续独立一步。
 *   在完成对齐之前，不要把这里的阈值当成现行行为。
 */
/**
 * 落地成可判断的数字阈值，供引擎和 prompt 共用。
 *
 * 以核销率为范例（当前 industry.json：p50 = 0.46，p75 = 0.62）：
 *   < p50        → high
 *   p50 ~ p75    → medium
 *   ≥ p75        → low（不列为问题）
 */
export const SEVERITY_RULE_TEXT =
  "按指标相对行业基准的位置定档：低于行业中位（p50）为 high；介于中位与前 25%（p75）之间为 medium；达到前 25%（p75）及以上为 low（不列为问题）。";

/* ============================================================
   按基准定档：把上面的文字变成可执行的判断
   ============================================================ */

/**
 * 按行业基准给「一个指标值」定档。
 *
 * 【为什么需要 better 参数】
 * 不是所有指标都越高越好。核销率、复购率越高越好（better = "high"），
 * 而获客成本、单条成本越低越好（better = "low"）。
 * 对 better = "low" 的指标，p75 是「前 25% 水平」但数值更小，
 * 判方向要整体翻过来，否则会把「成本很低」判成「成本很差」。
 *
 * 【为什么 p50/p75 相等时不做特殊处理】
 * 如果某个基准的 p50 与 p75 相同（数据没做好，或本来就是单一值），
 * 中间那一档「p50 到 p75 之间」宽度为 0，所有值都会落到 high 或 low。
 * 这是数据的缺陷，不该用代码兜底掩盖 —— 兜底会让错误数据看起来正常。
 *
 * @returns high / medium / low，含义见 SEVERITY_CRITERIA
 */
export function severityFromBenchmark(
  value: number,
  benchmark: Pick<BenchmarkPair, "p50" | "p75" | "better">,
): Severity {
  const { p50, p75, better } = benchmark;

  if (better === "high") {
    /* 越高越好：低于中位 = 差 */
    if (value < p50) return "high";
    if (value < p75) return "medium";
    return "low";
  }

  /* 越低越好：高于中位 = 差。p75 是更好的那一端，数值更小 */
  if (value > p50) return "high";
  if (value > p75) return "medium";
  return "low";
}

/**
 * 同上的「允许缺失」版本。
 *
 * 缺失时判 medium，不判 high。
 * 理由：不知道 ≠ 出了问题。把未填写判成 high，会让「催商家补数据」和
 * 「这家店真出事了」混进同一个优先级，商家会先去做错的事。
 * 缺失本身已经由 dataGaps 单独说明，不需要在严重度上再喊一遍。
 *
 * 为什么不能让调用方写 `value ?? 0` 再传进来：0 是一个真实的坏值，
 * 会被判成 high —— 等于把「没填」伪装成「填了 0，表现极差」。这是伪造数据。
 */
export function severityFromBenchmarkOrUnknown(
  value: number | null | undefined,
  benchmark: Pick<BenchmarkPair, "p50" | "p75" | "better">,
): Severity {
  if (value === null || value === undefined) return "medium";
  return severityFromBenchmark(value, benchmark);
}

/* ============================================================
   没有行业基准的指标：用业务阈值定档
   ============================================================ */

/**
 * 预算集中度（达人占渠道总预算的多少）。
 *
 * 为什么不用 severityFromBenchmark：industry.json 里没有「达人预算占比」这个基准。
 * 占比是结构指标，本来也没有普适的行业数字 —— 同行可能自己也押得太重。
 * 所以阈值来自业务判断，而不是同行比较。
 *
 * ⚠ 和原实现的差异（这是本次有意改变的页面输出）：
 *   原来只要 ≥ 35% 一律 high，35.0% 和 70% 同级，
 *   这是之前「所有问题都挤在 high」的直接原因之一。
 *   现在 35% ~ 50% 是 medium，≥ 50% 才是 high。
 */
export function severityFromCreatorShare(share: number): Severity {
  if (share >= 0.5) return "high";
  if (share >= 0.35) return "medium";
  return "low";
}

/* ============================================================
   渠道结构失衡：种草端与承接端的预算配比
   ============================================================ */

/**
 * 渠道角色划分。
 *
 * 依据是 codebase 里已经存在的说法，不是新造概念：
 *   - 达人探店、短视频自运营 → 种草（拉新，让人知道你）
 *   - 直播、搜索与团购卡、本地推 → 承接（转化，让来的人下单核销）
 *
 * diagnose.ts 里把直播间写成「核销转化效率较高的承接场景」、
 * 把搜索写成「承接的是已经想吃烤肉的高意愿客人」，用的就是这个二分。
 *
 * ⚠ 新增渠道时必须同时在这里归类，否则它会既不算种草也不算承接，
 *   两边的预算占比加起来不足 100%，结构判断会算错。
 *   为了让漏归类能被发现，calcChannelRoleShares 会把未归类的 id 一起返回。
 */
const ACQUISITION_CHANNELS = new Set(["creator", "content"]);
const CONVERSION_CHANNELS = new Set(["livestream", "search", "localpush"]);

export interface ChannelRoleShares {
  /** 种草端（拉新）占总预算的比例 */
  acquisition: number;
  /** 承接端（转化）占总预算的比例 */
  conversion: number;
  /** 没有归类的渠道 id —— 出现就说明上面两个 Set 该更新了 */
  unclassified: string[];
}

/**
 * 算种草端与承接端各占多少预算。
 *
 * @param channels 商家的渠道列表（只用 id 和 monthlySpend）
 */
export function calcChannelRoleShares(
  channels: { id: string; monthlySpend: number | null }[],
): ChannelRoleShares {
  let total = 0;
  let acquisition = 0;
  let conversion = 0;
  const unclassified: string[] = [];

  for (const channel of channels) {
    const spend = channel.monthlySpend ?? 0;
    total += spend;
    if (ACQUISITION_CHANNELS.has(channel.id)) {
      acquisition += spend;
    } else if (CONVERSION_CHANNELS.has(channel.id)) {
      conversion += spend;
    } else {
      unclassified.push(channel.id);
    }
  }

  if (total <= 0) return { acquisition: 0, conversion: 0, unclassified };

  return {
    acquisition: acquisition / total,
    conversion: conversion / total,
    unclassified,
  };
}

/**
 * 渠道结构失衡的档位。
 *
 * 【判据】种草端占比 − 承接端占比，即「拉来的流量有没有对应预算去接」。
 *
 * 【为什么用差值而不是单看一边】
 * 一家店种草 40%、承接 30%（差值 10）和种草 70%、承接 10%（差值 60）
 * 是两种完全不同的处境：后者拉来的人几乎没人接。
 * 只看「承接占比低」会把前一种也判成危重 —— 但那家店只是整体预算偏小。
 * 差值能区分「比例失衡」和「规模偏小」。
 *
 * 【阈值怎么来的】
 * 差值 ≥ 40 个百分点 → high，意味着一边压倒另一边超过 2 倍（70/30 就是 2.33 倍）。
 * 差值 20 ~ 40 → medium，结构偏斜但还有承接能力。
 * 差值 < 20 → low，两端大致均衡，不列为问题。
 *
 * 之所以用 40 而不是更小的数字：这个判断会直接进入 P0，
 * 阈值定得太松，附件里那种「种草 45%、承接 55%」的正常店也会被报成结构失衡。
 */
export function severityFromChannelMix(shares: ChannelRoleShares): Severity {
  const gap = shares.acquisition - shares.conversion;

  /*
   * 必须留容差，不能直接比 0.4。
   *
   * 实测踩过：当前商户种草 70%、承接 30%，差值写出来是 0.39999999999999997
   * （0.7 - 0.3 在二进制浮点里无法精确表示），
   * 用它去比 `>= 0.4` 会判成 false，本来该进 high 的掉到 medium。
   *
   * 这种错误特别难发现：数字印到页面上是 "70%" 和 "30%"，
   * 肉眼看差值就是 40 个百分点，但代码判出来不是。
   * 所以这里用 1e-9 的容差，而不是把阈值改成 0.3999
   * —— 后者是拿一个魔数去凑另一个魔数，下一个指标换个数值又会错。
   */
  const EPSILON = 1e-9;

  if (gap >= 0.4 - EPSILON) return "high";
  if (gap >= 0.2 - EPSILON) return "medium";
  return "low";
}

/**
 * 直播频次。
 *
 * 行业基准里只有「每月直播场次」的竞品数据，没有「合适的频次」这个 p50/p75，
 * 所以按档位本身的差距判：
 *   weekly（每周开）  → low，不是问题
 *   其他（1-3 场/月） → medium，承接偏薄
 *   none（完全不开）  → high，等于没有承接场景
 *   null（未填写）    → medium
 *
 * 为什么 null 判 medium 而不是 high：不知道 ≠ 出了问题。
 * 缺数据本身已经在 dataGaps 里单独说明，不该在严重度上再喊一次，
 * 否则「催商家补数据」会和「这家店真出事了」抢同一个优先级。
 */
export function severityFromLivestreamFreq(
  freq: "weekly" | "monthly" | "none" | null | undefined,
): Severity {
  if (freq === "weekly") return "low";
  if (freq === "none") return "high";
  return "medium";
}

/**
 * 拼给大模型看的严重度说明。
 *
 * 为什么放在这里而不是直接抄进 prompt：
 *   prompt 里抄一份，severity.ts 里留一份，两边迟早会不同步 ——
 *   而"模型按 A 口径、引擎按 B 口径"这种错误不会报错，只会让两版结论静默分叉。
 *   所以口径文字只写一次（上面的常量），v3 提示词和 Agent 提示词都调这个函数。
 *
 * 为什么提示词里要强调"必须能从 evidence 推出来"：
 *   模型知道该填 high/medium/low，但不知道凭什么填。没有这条约束，
 *   它会把"听起来严重"的判成 high —— 实测过那种输出：evidence 里全是优于 p75 的数字，
 *   severity 却写 high，读者一看就觉得不可信。
 */
export function buildSeverityPromptBlock(): string {
  return `## 严重度怎么定档（problems / opportunities 都按这把尺子，不许凭感觉）

判断依据只有一个：**该指标相对行业基准的位置**。不是金额大小，也不是"这件事听起来重不重要"。
基准数字（p50 / p75）从行业基准数据里取，取不到就写进 dataGaps，不要猜一个阈值。

${SEVERITY_RULE_TEXT}

逐档含义：
- high —— ${SEVERITY_CRITERIA.high}
- medium —— ${SEVERITY_CRITERIA.medium}
- low —— ${SEVERITY_CRITERIA.low}

三条硬性要求：
1. 每条 severity 必须能从它自己的 evidence 里的数字推出来。
   写了 high，evidence 里就得有低于 p50 的数字；只有优于 p75 的数字却写 high，属于定档错误。
2. 不要让一批结论全部挤在 high。
   3 条全是 high 等于没分轻重。只有在证据确实都劣于 p50 时才允许这样。
3. severity 影响展示顺序，直接影响商家先看哪条。
   把不紧急的判成 high，等于挤掉了真正该先处理的那条。`;
}
