"use client";

/**
 * 摘要框点开后的详情内容
 *
 * 只做「把已有数据摆出来」，不产生新结论：
 *   结论   ← finding.detail
 *   依据   ← finding.evidence（引擎原文，不重写）
 *   来源   ← finding.sourceIds → SourceChips（原有的溯源组件，点击开依据面板）
 *   动作   ← actions 里 channelId / 关键词能对上的那几条
 *   数据缺口 ← diagnosis.dataGaps（有就显示，没有不显示）
 *
 * 「动作」的匹配之所以用关键词而不是硬编码 id：
 *   finding 和 action 之间引擎没有存显式关联，硬编码 id 在 AI 版换成新 id 就会全空。
 *   这里退一步做「弱关联」：能配到就显示，配不到就不显示 —— 宁可少展示，不展示错的。
 */

import { AutoTerm } from "@/components/auto-term";
import { SourceChips } from "@/components/source-chips";
import { DrawerSection, NumberRow } from "@/components/result/result-drawer";
import type { SummaryTile } from "@/components/result/summary-grid";
import type { ActionItem, DiagnosisResult } from "@/lib/types";

/**
 * finding → 该找哪几条行动（按分类匹配）
 *
 * 【改造记录】原来是用 finding.id 做键硬编码（p_creator_dependency → ["达人"]），
 * 模型版返回 p1/o1 时全部落空，抽屉里「接下来做什么」整块不显示。
 * 现在改成按 finding.category（结论自带的分类）匹配 ——
 * 分类是有限枚举，规则版和模型版都能对上，不再依赖 id 的具体写法。
 */
const ACTION_HINTS_BY_CATEGORY: Record<string, string[]> = {
  预算结构: ["达人", "预算"],
  直播承接: ["直播"],
  到店转化: ["直播", "搜索", "核销"],
  内容产能: ["内容", "短视频"],
  新渠道: ["本地推"],
  复购: ["直播", "搜索", "复购"],
  搜索承接: ["搜索", "团购卡"],
  客单价: ["内容", "搜索", "套餐"],
  其他: [],
};

/** 一条行动是否命中关键词（title 或 detail 任一命中即可） */
function matchesAction(action: ActionItem, hints: string[]): boolean {
  const haystack = `${action.title} ${action.detail}`;
  return hints.some((hint) => haystack.includes(hint));
}

export function FindingDetail({
  tile,
  diagnosis,
  actions,
  activeSourceId,
  onSelectSource,
}: {
  tile: SummaryTile;
  diagnosis: DiagnosisResult;
  actions: ActionItem[];
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
}) {
  const { finding } = tile;
  /* 按分类匹配；分类缺失时用「其他」兜底 → 空数组 → 整块不显示 */
  const hints = ACTION_HINTS_BY_CATEGORY[finding.category ?? "其他"] ?? [];
  const relatedActions = hints.length
    ? actions.filter((action) => matchesAction(action, hints))
    : [];

  return (
    <>
      {/* 结论 */}
      <p className="mb-5 text-[15px] leading-relaxed tracking-tight text-slate-900">
        <AutoTerm text={finding.detail} />
      </p>

      {/* 关键数字：有指标就摆，没有就整块不出现 */}
      {tile.metric ? (
        <DrawerSection title="关键数字">
          <NumberRow
            items={[
              {
                value: tile.metric.value,
                label: tile.metric.label,
                hint: tile.metric.hint,
              },
            ]}
          />
        </DrawerSection>
      ) : null}

      {/* 依据：引擎原文 */}
      <DrawerSection title="为什么这么判断">
        <ul className="space-y-2">
          <li className="relative pl-4 text-[13px] leading-relaxed text-slate-600">
            <span className="absolute left-0.5 top-2 size-1 rounded-full bg-slate-300" aria-hidden />
            <AutoTerm text={finding.evidence} />
          </li>
        </ul>
        <div className="mt-2.5">
          <SourceChips
            ids={finding.sourceIds}
            activeSourceId={activeSourceId}
            onSelectSource={onSelectSource}
          />
        </div>
      </DrawerSection>

      {/* 动作：弱关联，配不到就不显示 */}
      {relatedActions.length > 0 ? (
        <DrawerSection title="接下来做什么">
          <ol className="space-y-3">
            {relatedActions.map((action, index) => (
              <li key={action.id} className="flex gap-2.5">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-brand-soft font-mono text-[11px] font-semibold text-brand-ink">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] leading-relaxed text-slate-900">
                    {action.title}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-slate-500">
                    {action.detail}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span>谁做：{action.owner}</span>
                    <span>什么时候：{action.timeframe}</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </DrawerSection>
      ) : null}

      {/* 数据缺口：引擎给的全量缺口，这里只提示存在这件事 */}
      {diagnosis.dataGaps.length > 0 ? (
        <DrawerSection title="这份判断的边界">
          <ul className="space-y-1">
            {diagnosis.dataGaps.map((gap) => (
              <li key={gap} className="text-[11.5px] leading-relaxed text-slate-500">
                · {gap}
              </li>
            ))}
          </ul>
        </DrawerSection>
      ) : null}
    </>
  );
}
