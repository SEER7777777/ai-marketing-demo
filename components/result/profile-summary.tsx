"use client";

/**
 * 左侧经营画像摘要栏（诊断后停留在这里，只读）
 *
 * 数据来源：直接读 MerchantProfile，不做任何新计算。
 * 比例字段（核销率/复购率/毛利率）用 lib/engine/derive.ts 的三个纯函数，
 * 和引擎用的是同一份实现 —— 所以侧栏的数字和诊断结论里的数字永远一致。
 *
 * 为什么单独成一个组件而不复用 LiveStatsBar：
 *   LiveStatsBar 是三行横排的「表」，适合宽度充裕的顶部；
 *   侧栏只有 296px 宽，必须改成「标签 …… 数值」的点线对齐列表才不挤。
 *   两者展示的是同一份事实，只是排法不同。
 */

import { PencilLine } from "lucide-react";

import { marginRate, ratio } from "@/lib/engine/derive";
import { cn } from "@/lib/utils";
import type { MerchantProfile } from "@/lib/types";

const CREATOR_LABEL: Record<string, string> = {
  none: "没合作过",
  tried_few: "试过几次",
  ongoing: "一直在合作",
};

const LIVESTREAM_LABEL: Record<string, string> = {
  none: "没做过",
  monthly: "每月 1–3 场",
  weekly: "每周都有",
};

const pct = (value: number | null) =>
  value === null ? "—" : `${Math.round(value * 1000) / 10}%`;

const money = (value: number | null) => {
  if (value === null) return "—";
  if (value >= 10000) return `¥${Math.round(value / 1000) / 10}万`;
  return `¥${value.toLocaleString("zh-CN")}`;
};

export function ProfileSummary({
  profile,
  onEdit,
}: {
  profile: MerchantProfile;
  onEdit: () => void;
}) {
  const redemptionRate = ratio(profile.redeemedOrders, profile.soldOrders);
  const repeatRate = ratio(profile.repeatCustomers, profile.visitedCustomers);
  const margin = marginRate(profile.avgTicket, profile.costPerOrder);

  const groups: { title: string; rows: { k: string; v: string; flag?: boolean }[] }[] = [
    {
      title: "单店经济",
      rows: [
        { k: "客单价", v: profile.avgTicket === null ? "—" : `¥${profile.avgTicket}` },
        { k: "每单成本", v: profile.costPerOrder === null ? "—" : `¥${profile.costPerOrder}` },
        { k: "毛利率", v: pct(margin) },
      ],
    },
    {
      title: "转化表现",
      rows: [
        { k: "核销率", v: pct(redemptionRate), flag: redemptionRate !== null },
        { k: "复购率", v: pct(repeatRate) },
        {
          k: "30 天单量",
          v: profile.soldOrders === null ? "—" : `${profile.soldOrders.toLocaleString("zh-CN")} 单`,
        },
      ],
    },
    {
      title: "内容与预算",
      rows: [
        {
          k: "达人合作",
          v: profile.creatorHistory === null ? "—" : (CREATOR_LABEL[profile.creatorHistory] ?? "—"),
        },
        {
          k: "直播频次",
          v: profile.livestreamFreq === null ? "—" : (LIVESTREAM_LABEL[profile.livestreamFreq] ?? "—"),
        },
        {
          k: "每周内容",
          v: profile.weeklyContentCount === null ? "—" : `${profile.weeklyContentCount} 条`,
        },
        { k: "月预算", v: money(profile.monthlyBudget) },
      ],
    },
  ];

  return (
    <aside
      aria-label="经营画像摘要"
      className="tile h-fit overflow-hidden border border-black/5 lg:sticky lg:top-[64px] lg:max-h-[calc(100vh-84px)] lg:overflow-y-auto"
    >
      {/* 头部压紧：原来 pt-4/pb-3.5 让标题区占了近 60px，收窄后整栏显得头重脚轻 */}
      <div className="border-b border-black/5 px-3 pb-2.5 pt-3">
        <div className="flex items-center gap-1.5">
          <h2 className="truncate text-[13px] font-semibold tracking-tight text-slate-900">
            {profile.storeName}
          </h2>
          <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[10px] text-emerald-800">
            已填写
          </span>
        </div>
        <p className="mt-0.5 truncate text-[11px] text-slate-500">
          {profile.city} · {profile.industry}
        </p>
      </div>

      {/* 分组之间从 mt-3 收到 mt-2.5，行距从 py-1 收到 py-[3px]：
          9 行数据省下约 40px 高度，二维码栏整体不再比右侧第一篇框还高 */}
      <div className="px-3 py-2">
        {groups.map((group, index) => (
          <div key={group.title} className={cn(index > 0 && "mt-2.5")}>
            <h3 className="mb-1 font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {group.title}
            </h3>
            {group.rows.map((row) => (
              <div
                key={row.k}
                className="flex min-w-0 items-baseline gap-1.5 py-[3px] text-[12px] leading-snug"
              >
                <span className="shrink-0 text-slate-600">{row.k}</span>
                <span className="min-w-1.5 flex-1 -translate-y-[2px] border-b border-dotted border-slate-300" />
                <span
                  className={cn(
                    "max-w-[58%] truncate text-right font-semibold tnum",
                    row.flag ? "text-rose-700" : "text-slate-900",
                  )}
                  title={row.v}
                >
                  {row.v}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="border-t border-black/5 bg-slate-50/80 px-3 py-2">
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 text-[11.5px] text-slate-600 transition-colors hover:text-brand-ink"
        >
          <PencilLine className="size-3" aria-hidden />
          改数据重新诊断
        </button>
      </div>
    </aside>
  );
}
