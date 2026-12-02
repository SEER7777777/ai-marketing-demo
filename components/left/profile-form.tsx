"use client";

import { useId } from "react";

import { Disclosure } from "@/components/disclosure";
import { SectionCard } from "@/components/section-card";
import { Term } from "@/components/term";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { marginRate, ratio } from "@/lib/engine/derive";
import { SLOT_DEFINITIONS, getMissingSlots, toPatch } from "@/lib/engine/followup";
import type { ChannelHistory, MerchantProfile, SlotField } from "@/lib/types";

/** 三个补充字段的中文名（选项文案直接复用追问库，避免两处定义不一致） */
const SLOT_LABELS: Record<SlotField, string> = {
  creatorHistory: "达人合作历史",
  livestreamFreq: "直播频次",
  weeklyContentCount: "每周内容条数",
};

const fmtPct = (value: number | null) =>
  value === null ? "未填写" : `${Math.round(value * 1000) / 10}%`;

/**
 * 受控表单：自己不存数据，值从父组件来，改动通过 onChange 上报。
 *
 * 排版约定（避免"对不齐"）：
 *   1) 单位一律做成输入框后缀，标签只写名称 —— 标签短、基线齐；
 *   2) 两列只放短字段（金额、数量）；带长选项文字的下拉一律单列、左标签右控件；
 *   3) 每组的自动计算结果贴在组内，因果不跨组。
 *
 * 两种形态（2026-11-17 新增）：
 *   variant="plain"    —— 表单屏用：不再套 SectionCard（父组件已给了大卡片外壳）
 *   variant="section"  —— 结果页用：保留原来的可折叠 SectionCard，行为完全没变
 */
export function ProfileForm({
  profile,
  onChange,
  variant = "section",
}: {
  profile: MerchantProfile;
  onChange: (patch: Partial<MerchantProfile>) => void;
  variant?: "plain" | "section";
}) {
  const channelTotal = profile.channels.reduce((sum, c) => sum + (c.monthlySpend ?? 0), 0);
  const budget = profile.monthlyBudget;
  const diff = budget === null ? null : budget - channelTotal;
  const missing = getMissingSlots(profile);
  /** 给下拉和渠道输入框生成不重复的 id（它们写在 map 里，不能各自调 hook） */
  const formId = useId();

  const redemptionRate = ratio(profile.redeemedOrders, profile.soldOrders);
  const repeatRate = ratio(profile.repeatCustomers, profile.visitedCustomers);
  const margin = marginRate(profile.avgTicket, profile.costPerOrder);

  const invalidRedemption =
    profile.redeemedOrders !== null &&
    profile.soldOrders !== null &&
    profile.redeemedOrders > profile.soldOrders;
  const invalidRepeat =
    profile.repeatCustomers !== null &&
    profile.visitedCustomers !== null &&
    profile.repeatCustomers > profile.visitedCustomers;
  const invalidMargin =
    profile.avgTicket !== null &&
    profile.costPerOrder !== null &&
    profile.costPerOrder >= profile.avgTicket;

  const fields = (
      <div className="space-y-6">
        {/* ───────────────── ① 单店经济 ───────────────── */}
        <Group title="① 单店经济" hint="一单卖多少、赚多少">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
            <NumberField
              label="客单价"
              suffix="元/单"
              value={profile.avgTicket}
              onChange={(v) => onChange({ avgTicket: v })}
            />
            <NumberField
              label="每单直接成本"
              suffix="元/单"
              value={profile.costPerOrder}
              onChange={(v) => onChange({ costPerOrder: v })}
            />
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            每单直接成本指食材、包装、平台佣金这类「卖一单就多花一份」的钱；房租和工资不填在这里。
          </p>
          <ResultLine>
            <Term k="毛利率" /> 自动算：<b className="text-slate-900">{fmtPct(margin)}</b>
          </ResultLine>
        </Group>

        {/* ───────────────── ② 转化表现 ───────────────── */}
        <Group title="② 转化表现" hint="填数量就行，比例自动算">
          <div className="grid grid-cols-1 gap-x-3 gap-y-3 sm:grid-cols-2">
            <NumberField
              label="30 天售出"
              suffix="单"
              value={profile.soldOrders}
              onChange={(v) => onChange({ soldOrders: v })}
            />
            <NumberField
              label="30 天核销"
              suffix="单"
              value={profile.redeemedOrders}
              onChange={(v) => onChange({ redeemedOrders: v })}
            />
            <NumberField
              label="90 天到店"
              suffix="人"
              value={profile.visitedCustomers}
              onChange={(v) => onChange({ visitedCustomers: v })}
            />
            <NumberField
              label="90 天复购"
              suffix="人"
              value={profile.repeatCustomers}
              onChange={(v) => onChange({ repeatCustomers: v })}
            />
          </div>
          <ResultLine>
            <Term k="核销率" />：<b className="text-slate-900">{fmtPct(redemptionRate)}</b>
            {" · "}
            <Term k="复购率" />：<b className="text-slate-900">{fmtPct(repeatRate)}</b>
          </ResultLine>
        </Group>

        {/* ───────────────── ③ 线上经营现状 ───────────────── */}
        <Group title="③ 线上经营现状" hint="不填就只能拿行业平均来猜">
          <div className="space-y-2">
            {SLOT_DEFINITIONS.map((slot) => {
              const current = profile[slot.field];
              const selectId = `${formId}-slot-${slot.field}`;
              return (
                <RowField key={slot.field} label={SLOT_LABELS[slot.field]} htmlFor={selectId}>
                  <select
                    id={selectId}
                    value={current === null || current === undefined ? "" : String(current)}
                    onChange={(event) => {
                      const raw = event.target.value;
                      onChange(toPatch(slot.field, raw === "" ? null : raw));
                    }}
                    className="h-11 w-full rounded-lg border border-border bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <option value="">未填写</option>
                    {slot.options.map((option) => (
                      <option key={String(option.value)} value={String(option.value)}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </RowField>
              );
            })}
          </div>
        </Group>

        {/* ───────────────── ④ 预算与目标 ───────────────── */}
        <Group title="④ 预算与目标" hint="准备投多少、想涨多少、这笔钱怎么分">
          <div className="grid grid-cols-1 gap-x-3 gap-y-3 sm:grid-cols-2">
            <NumberField
              label="营销预算"
              suffix="元/月"
              step={1000}
              value={profile.monthlyBudget}
              onChange={(v) => onChange({ monthlyBudget: v })}
            />
            <NumberField
              label="目标核销成交额提升"
              suffix="%"
              value={
                profile.goal.targetLiftRate === null
                  ? null
                  : Math.round(profile.goal.targetLiftRate * 1000) / 10
              }
              onChange={(v) =>
                onChange({ goal: { ...profile.goal, targetLiftRate: v === null ? null : v / 100 } })
              }
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs text-slate-500">这笔预算目前怎么分（历史月投入）</div>
            {profile.channels.map((channel) => (
              <RowField
                key={channel.id}
                label={channel.label}
                htmlFor={`${formId}-channel-${channel.id}`}
              >
                <div className="relative">
                  <Input
                    id={`${formId}-channel-${channel.id}`}
                    type="number"
                    inputMode="decimal"
                    step={500}
                    placeholder="未填写"
                    aria-describedby={`${formId}-channel-${channel.id}-suffix`}
                    className="h-11 pr-14 tnum"
                    value={channel.monthlySpend === null ? "" : String(channel.monthlySpend)}
                    onChange={(event) => {
                      const raw = event.target.value;
                      const spend = raw === "" ? null : Number(raw);
                      onChange({
                        channels: profile.channels.map((c) =>
                          c.id === channel.id
                            ? { ...c, monthlySpend: spend !== null && Number.isFinite(spend) ? spend : null }
                            : c,
                        ),
                      });
                    }}
                  />
                  <span
                    id={`${formId}-channel-${channel.id}-suffix`}
                    className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-500"
                  >
                    元
                  </span>
                </div>
              </RowField>
            ))}
          </div>

          <ResultLine tone={diff === null || diff !== 0 ? "warn" : "good"}>
            渠道合计 <b className="text-slate-900">{channelTotal.toLocaleString("zh-CN")}</b> / 预算{" "}
            <b className="text-slate-900">
              {budget === null ? "未填写" : budget.toLocaleString("zh-CN")}
            </b>
            {diff === null
              ? " · 待填预算"
              : diff === 0
                ? " · 刚好用满"
                : diff > 0
                  ? ` · 还剩 ${diff.toLocaleString("zh-CN")} 元未分配`
                  : ` · 超出 ${Math.abs(diff).toLocaleString("zh-CN")} 元`}
          </ResultLine>
        </Group>

        {/* ───────────────── 公式与校验 ───────────────── */}
        <Disclosure summary="计算公式与数据校验">
          <ul className="space-y-1">
            <li>
              毛利率 = (客单价 − 每单直接成本) ÷ 客单价
              {profile.avgTicket !== null && profile.costPerOrder !== null
                ? ` = (${profile.avgTicket} − ${profile.costPerOrder}) ÷ ${profile.avgTicket} = ${fmtPct(margin)}`
                : "（缺金额，算不出来）"}
            </li>
            <li>
              核销率 = 核销单数 ÷ 售出单数
              {profile.redeemedOrders !== null && profile.soldOrders !== null
                ? ` = ${profile.redeemedOrders} ÷ ${profile.soldOrders} = ${fmtPct(redemptionRate)}`
                : "（缺数量，算不出来）"}
            </li>
            <li>
              复购率 = 复购客数 ÷ 到店客数
              {profile.repeatCustomers !== null && profile.visitedCustomers !== null
                ? ` = ${profile.repeatCustomers} ÷ ${profile.visitedCustomers} = ${fmtPct(repeatRate)}`
                : "（缺数量，算不出来）"}
            </li>
          </ul>

            {invalidRedemption || invalidRepeat || invalidMargin ? (
            <div className="mt-2 space-y-0.5 text-rose-700">
              {invalidMargin ? <div>每单直接成本不应高于或等于客单价。</div> : null}
              {invalidRedemption ? <div>核销单数不应多于售出单数。</div> : null}
              {invalidRepeat ? <div>复购客数不应多于到店客数。</div> : null}
            </div>
          ) : (
            <div className="mt-2 text-emerald-700">三项校验都正常。</div>
          )}
        </Disclosure>
      </div>
  );

  /* 结果页形态：保留原来的可折叠 SectionCard，行为一字未改 */
  if (variant === "section") {
    return (
      <SectionCard
        title="经营画像"
        collapsible
        hint={
          missing.length > 0
            ? `${profile.storeName} · 还有 ${missing.length} 项待补 · 填完点标题就能收起`
            : `${profile.storeName} · 信息已完整 · 点标题可以收起`
        }
      >
        {fields}
      </SectionCard>
    );
  }

  /* 表单屏形态：父组件已经给了大卡片外壳，这里只出字段本身 */
  return fields;
}

/* ==================== 排版小组件 ==================== */

/** 分组标题 + 说明 */
function Group({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2.5 border-t border-dashed border-slate-200 pt-3 first:border-0 first:pt-0">
      <div>
        <div className="text-xs font-semibold text-slate-800">{title}</div>
        {hint ? <div className="mt-0.5 text-xs text-slate-500">{hint}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** 组内结果行 */
function ResultLine({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "good" | "warn";
}) {
  const cls =
    tone === "good"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : tone === "warn"
        ? "border-amber-200 bg-amber-50 text-amber-900"
        : "border-border bg-muted text-slate-700";
  return <div className={`rounded-lg border px-2.5 py-1.5 text-xs ${cls}`}>{children}</div>;
}

/**
 * 数字输入：单位做成右侧后缀。
 * 这样标签只写名称，同一行两个框的宽度和基线永远一致 —— 不会再出现"一个换行一个不换行"的错位。
 *
 * 单位只用后缀表达，标签里不再重复（2026-11-17 调整）：
 *   改前：标签「客单价 元/单」+ 后缀「元/单」
 *   改后：标签「客单价」     + 后缀「元/单」
 * 理由：同一个信息写两遍，视觉上像两个不同的东西，且标签一长就换行、两列对不齐。
 *
 * 无障碍：Label 用 htmlFor 绑到 Input 的 id 上，读屏才不会只念「未填值」；
 * 后缀单位登记为 aria-describedby，让读屏念成「客单价，元/单」——
 * 所以「标签不写单位」不影响读屏用户，单位信息仍然在无障碍树里。
 */
function NumberField({
  label,
  suffix,
  value,
  step = 1,
  onChange,
}: {
  label: string;
  suffix: string;
  value: number | null;
  step?: number;
  onChange: (value: number | null) => void;
}) {
  const id = useId();
  const describedBy = `${id}-suffix`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="block truncate text-xs font-medium text-slate-700">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          placeholder="未填写"
          aria-describedby={describedBy}
          /* pr-16 而不是 pr-14：给「元/单」「元/月」这类两字单位留够位置，
             9 位数填进去也不会压到单位上（已用 999999999 压测过） */
          className="h-11 pr-16 tnum"
          value={value === null ? "" : String(value)}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === "") {
              onChange(null);
              return;
            }
            const parsed = Number(raw);
            onChange(Number.isFinite(parsed) ? parsed : null);
          }}
        />
        <span
          id={describedBy}
          className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 whitespace-nowrap text-xs text-slate-500"
        >
          {suffix}
        </span>
      </div>
    </div>
  );
}

/**
 * 左标签 · 右控件：用于选项文字较长的下拉和渠道列表，天然对齐。
 *
 * 无障碍：用 <label htmlFor> 绑定，控件由调用方传 id 进来。
 * 不用 aria-label —— 视觉标签已经在了，再写一遍会维护两处文案。
 */
function RowField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      {htmlFor ? (
        <Label
          htmlFor={htmlFor}
          className="w-24 shrink-0 truncate text-xs font-medium text-slate-700"
        >
          {label}
        </Label>
      ) : (
        <span className="w-24 shrink-0 truncate text-xs font-medium text-slate-700">{label}</span>
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}