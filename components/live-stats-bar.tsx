"use client";

/**
 * 实时数据带：商户填进去的原始数据，紧贴在 Hero 下面
 *
 * 和 Hero 的分工：
 *   Hero  = 算出来的结论（核销率、复购率、达人依赖度、目标可行性）
 *   数据带 = 你填进去的事实（单价、成本、单量、渠道、线上能力）
 * 刻意不重复：这里不显示任何自动算出来的比例。
 *
 * 排版：网格排成「表」——行标签占左列，数值等宽右对齐，扫一眼能比大小。
 */

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MerchantProfile } from "@/lib/types";

const CREATOR_LABEL: Record<string, string> = {
  none: "没合作过",
  tried_few: "试过几次",
  ongoing: "一直在合作",
};

const LIVESTREAM_LABEL: Record<string, string> = {
  none: "没做过",
  monthly: "每月 1-3 场",
  weekly: "每周都有",
};

const money = (value: number | null) =>
  value === null ? "未填写" : `¥${value.toLocaleString("zh-CN")}`;

const countOf = (value: number | null) => (value === null ? "未填写" : value.toLocaleString("zh-CN"));

export function LiveStatsBar({ profile }: { profile: MerchantProfile }) {
  const channelTotal = profile.channels.reduce((sum, c) => sum + (c.monthlySpend ?? 0), 0);
  const budget = profile.monthlyBudget;
  const diff = budget === null ? null : budget - channelTotal;

  const budgetCell =
    budget === null ? (
      <>
        <Num>{money(channelTotal)}</Num>
        <Dim>（月预算未填）</Dim>
      </>
    ) : diff === 0 ? (
      <>
        <Num>{money(channelTotal)}</Num>
        <Dim>= 预算</Dim>
        <Check className="size-3.5 text-emerald-600" aria-hidden />
      </>
    ) : diff !== null && diff > 0 ? (
      <>
        <Num>{money(channelTotal)}</Num>
        <Dim>/ 预算 {money(budget)}，还剩</Dim>
        <Num>{money(diff)}</Num>
      </>
    ) : (
      <>
        <Num>{money(channelTotal)}</Num>
        <Dim>/ 预算 {money(budget)}，超出</Dim>
        <Num className="text-rose-700">{money(Math.abs(diff ?? 0))}</Num>
      </>
    );

  const rows: { label: string; cells: [string, React.ReactNode][] }[] = [
    {
      label: "门店经济",
      cells: [
        ["客单价", `${countOf(profile.avgTicket)} 元/单`],
        ["每单直接成本", `${countOf(profile.costPerOrder)} 元`],
        ["月预算", money(profile.monthlyBudget)],
        [
          "目标提升",
          profile.goal.targetLiftRate === null
            ? "未填写"
            : `+${Math.round(profile.goal.targetLiftRate * 1000) / 10}%`,
        ],
      ],
    },
    {
      label: "转化数据",
      cells: [
        ["30 天售出", `${countOf(profile.soldOrders)} 单`],
        ["其中核销", `${countOf(profile.redeemedOrders)} 单`],
        ["90 天到店", `${countOf(profile.visitedCustomers)} 人`],
        ["其中复购", `${countOf(profile.repeatCustomers)} 人`],
      ],
    },
    {
      label: "线上经营",
      cells: [
        ["达人", profile.creatorHistory === null ? "未填写" : CREATOR_LABEL[profile.creatorHistory]],
        ["直播", profile.livestreamFreq === null ? "未填写" : LIVESTREAM_LABEL[profile.livestreamFreq]],
        ["内容", profile.weeklyContentCount === null ? "未填写" : `每周 ${profile.weeklyContentCount} 条`],
        ["渠道投入", budgetCell],
      ],
    },
  ];

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card text-xs">
      {rows.map((row, index) => (
        <div
          key={row.label}
          className={cn("grid grid-cols-[4.5rem_1fr]", index > 0 && "border-t border-border")}
        >
          <div className="bg-muted/60 px-3 py-2 font-medium text-slate-500">{row.label}</div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-3 py-2">
            {row.cells.map(([key, value]) => (
              <span key={key}>
                <Dim>{key}</Dim> <Num>{value}</Num>
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Num({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <b className={cn("font-medium tabular-nums text-slate-900", className)}>{children}</b>
  );
}

function Dim({ children }: { children: React.ReactNode }) {
  return <span className="text-slate-500">{children}</span>;
}
