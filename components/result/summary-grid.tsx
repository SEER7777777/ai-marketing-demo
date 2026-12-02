"use client";

/**
 * 并列摘要框网格（Bento）
 *
 * ⚠ 这一层只做「展示」，不产生任何新数字。
 *    框里的每个数都来自下面三个既有出口，一个都不新算：
 *      1) diagnosis.metrics      —— lib/engine/metrics.ts（指标白名单）
 *      2) diagnosis.problems     —— 引擎已经排好序的 Top3 问题
 *      3) diagnosis.opportunities—— 引擎已经排好序的 Top3 机会
 *
 * 之所以不自己算「可挽回金额」这类数：
 *   引擎没提供，硬凑一个等于在 UI 层伪造业务结论 —— 这是这次替换的红线。
 *
 * 排序口径（纯展示层）：严重度高 → 中 → 低，同级按引擎原始顺序。
 * 引擎内部已经按 severity 排过，这里再排一次是为了「问题」和「机会」混排后仍稳定。
 */

import { ArrowUpRight, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { METRIC_LABELS } from "@/lib/engine/metrics";
import { compareSeverityDesc } from "@/lib/severity";
import type { DiagnosisFinding, DiagnosisMetric, DiagnosisResult, Severity } from "@/lib/types";

/** 优先级色块：高=红，中=琥珀，低=中性。语义色只表状态，不表分类 */
const PRIORITY_STYLE: Record<Severity, { label: string; className: string }> = {
  high: { label: "P0", className: "bg-rose-100 text-rose-700" },
  medium: { label: "P1", className: "bg-amber-100 text-amber-800" },
  low: { label: "P2", className: "bg-slate-200 text-slate-700" },
};

/** 一张摘要框的完整数据 */
export interface SummaryTile {
  /** 唯一键，抽屉靠它取详情 */
  key: string;
  kind: "problem" | "opportunity";
  /** P0 / P1 */
  priority: Severity;
  /** 分类标签，如「到店转化」 */
  category: string;
  /** 一句话标题（来自 finding.title，不截断原文） */
  title: string;
  /** 摘要（来自 finding.detail） */
  summary: string;
  /** 主数字（来自 metrics 白名单；取不到就不显示，不编） */
  metric?: { value: string; label: string; hint?: string; tone: string };
  /** 原始 finding，抽屉要用 */
  finding: DiagnosisFinding;
}

/**
 * 把 finding 的字段翻译成一张摘要框。
 *
 * 【改造记录】这里原来有两张硬编码映射表：
 *   CATEGORY_BY_ID（finding.id → 分类）和 METRIC_KEY_BY_ID（finding.id → 指标名）。
 *   它们只认识规则版的 8 个 id，模型版返回 p1/o1 时：
 *     分类 → 全部退化成「诊断结论」
 *     主数字 → 全部消失
 *   于是模型版卡片变成「纯标题 + 200 字正文」，看起来比规则版乱。
 *   现在分类和指标键都由 finding 自己带着走（category / metricKey 字段），
 *   展示层只做取值，不再猜 id。
 */
const toTile = (
  finding: DiagnosisFinding,
  kind: SummaryTile["kind"],
  metricByLabel: Map<string, DiagnosisMetric>,
): SummaryTile => {
  const metricLabel = finding.metricKey ? METRIC_LABELS[finding.metricKey] : undefined;
  const metric = metricLabel ? metricByLabel.get(metricLabel) : undefined;
  return {
    key: finding.id,
    kind,
    priority: finding.severity,
    category: finding.category ?? "其他",
    title: finding.title,
    /**
     * 卡片摘要优先用 finding.summary（≤40 字）；
     * 没有这个字段时才退回 detail —— 老数据 / 模型漏填时的兜底，
     * 但会在下方截断，不让 200 字正文把卡片撑爆。
     */
    summary: finding.summary ?? truncate(finding.detail, 60),
    metric: metric
      ? { value: metric.value, label: metric.label, hint: metric.hint, tone: metric.tone }
      : undefined,
    finding,
  };
};

/** 兜底截断：只在 finding.summary 缺失时用到，按句号/分号切，避免切一半的词 */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const cut = Math.max(
    head.lastIndexOf("。"),
    head.lastIndexOf("；"),
    head.lastIndexOf("，"),
  );
  return cut > max * 0.5 ? `${head.slice(0, cut + 1)}` : `${head}…`;
}

export function buildSummaryTiles(
  diagnosis: DiagnosisResult,
  /**
   * 可用的指标集合，默认用 diagnosis.metrics。
   *
   * 为什么要允许外部传进来：
   *   diagnosis.metrics 只有 4 格（DEFAULT_METRIC_KEYS），但引擎的指标注册表里其实有 7 个
   *   （buildMetricRegistry）。「月预算」「目标提升」「毛利率」这 3 个不在 4 格默认位里，
   *   只读 diagnosis.metrics 就会有 3 张框没有数字 —— 主数字这条信息纪律就断了一半。
   *   父组件传全量注册表进来，这里仍然只做「取数展示」，一个数都不新算。
   */
  metrics: DiagnosisMetric[] = diagnosis.metrics,
): SummaryTile[] {
  const metricByLabel = new Map<string, DiagnosisMetric>();
  for (const metric of metrics) metricByLabel.set(metric.label, metric);

  /* 问题和机会混排：先按严重度，同级保持引擎原始顺序（sort 是稳定的） */
  const tiles = [
    ...diagnosis.problems.map((f) => toTile(f, "problem", metricByLabel)),
    ...diagnosis.opportunities.map((f) => toTile(f, "opportunity", metricByLabel)),
  ];

  return tiles
    .map((tile, index) => ({ tile, index }))
    .sort((a, b) => {
      const bySeverity = compareSeverityDesc(a.tile.priority, b.tile.priority);
      return bySeverity !== 0 ? bySeverity : a.index - b.index;
    })
    .map((entry) => entry.tile);
}

/** 语义色 → 文字色（和 lib/tone.ts 的 toneValue 保持一致，这里只取数字色） */
const TONE_VALUE: Record<string, string> = {
  good: "text-emerald-700",
  warn: "text-amber-700",
  bad: "text-rose-700",
  neutral: "text-slate-900",
};

export function SummaryGrid({
  diagnosis,
  metrics,
  onOpen,
}: {
  diagnosis: DiagnosisResult;
  /** 全量指标注册表（7 个）；不传就退回 diagnosis.metrics（4 个） */
  metrics?: DiagnosisMetric[];
  onOpen: (tile: SummaryTile) => void;
}) {
  const tiles = buildSummaryTiles(diagnosis, metrics);

  if (tiles.length === 0) {
    return (
      <div className="tile p-5 text-sm text-slate-600">
        这份诊断没有产出具体问题或机会点。可以先补齐左侧缺失的信息，再重新诊断。
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
      {tiles.map((tile, index) => {
        /**
         * 第一张跨两列放大：一屏只有一个主角。
         *
         * 剩余的框数是奇数时，最后一张也跨两列 ——
         * 否则 2 列网格最后一行会空半格，右边留一块白，看着像少加载了一个框。
         * （比如 6 张框：1 张跨列 + 5 张 → 最后一张补满，不留洞）
         */
        const rest = tiles.length - 1;
        const lastIsOrphan = index === tiles.length - 1 && rest % 2 === 1;
        return (
          <Tile
            key={tile.key}
            tile={tile}
            hero={index === 0}
            spanFull={lastIsOrphan}
            onOpen={() => onOpen(tile)}
          />
        );
      })}
    </div>
  );
}

function Tile({
  tile,
  hero,
  spanFull,
  onOpen,
}: {
  tile: SummaryTile;
  hero: boolean;
  spanFull: boolean;
  onOpen: () => void;
}) {
  const priority = PRIORITY_STYLE[tile.priority];

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${priority.label} ${tile.category}：${tile.title}，点击查看详情`}
      className={cn(
        "tile tile-interactive group/tile flex w-full flex-col gap-0 p-4 text-left sm:p-5",
        (hero || spanFull) && "md:col-span-2",
        hero
          ? "border border-brand/20 bg-[linear-gradient(160deg,#ffffff_0%,#fff6f8_100%)]"
          : "border border-black/5",
      )}
    >
      {/* 优先级 + 分类 + 可点暗示 */}
      <span className="flex items-center gap-2">
        <span
          className={cn(
            "rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide tnum",
            priority.className,
          )}
        >
          {priority.label}
        </span>
        <span className="text-[11px] text-slate-500">{tile.category}</span>
        {tile.kind === "opportunity" ? (
          <span className="rounded-[5px] bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
            机会
          </span>
        ) : null}
        <ArrowUpRight
          className="ml-auto size-3.5 shrink-0 text-slate-400 transition-colors group-hover/tile:text-brand-ink"
          aria-hidden
        />
      </span>

      {/* 一句话标题 */}
      <span
        className={cn(
          "mt-2 block font-semibold leading-snug tracking-tight text-slate-900",
          hero ? "text-base sm:text-lg" : "text-[15px]",
        )}
      >
        {tile.title}
      </span>

      {/* 摘要：只写「是什么」，不写「为什么」 */}
      <span className="mt-1 block text-[13px] leading-relaxed text-slate-600">
        {tile.summary}
      </span>

      {/* 主数字 + 基准对照 */}
      {tile.metric ? (
        <span className="mt-auto flex flex-wrap items-end gap-x-4 gap-y-1 pt-3">
          <span
            className={cn(
              "tnum font-semibold leading-none tracking-tight",
              hero ? "text-3xl" : "text-2xl",
              TONE_VALUE[tile.metric.tone] ?? "text-slate-900",
            )}
          >
            {tile.metric.value}
          </span>
          <span className="flex flex-col gap-0.5 pb-0.5">
            <span className="text-[11px] text-slate-500">{tile.metric.label}</span>
            {tile.metric.hint ? (
              <span className="text-[11px] leading-snug text-slate-600">{tile.metric.hint}</span>
            ) : null}
          </span>
        </span>
      ) : null}

      {/* 明确说清点开能得到什么 */}
      <span className="mt-3 flex items-center gap-1 border-t border-black/5 pt-2.5 text-[11px] text-slate-500">
        点击查看：依据、数据来源和接下来要做的动作
        <span className="font-medium text-brand-ink">详情</span>
        <ChevronRight className="size-3 text-brand-ink" aria-hidden />
      </span>
    </button>
  );
}
