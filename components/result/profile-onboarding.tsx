"use client";

/**
 * 表单屏：未填画像时只显示这个，右侧什么都不给
 *
 * 和原型一致的三条：
 *   1) 必填项没填满时「开始诊断」是禁用态（不是点了才报错）
 *   2) 填数量不填百分比，比例在框下方实时算出来
 *   3) 顶部是「填画像 / 看结果」两步指示
 *
 * ⚠ 必填项只是**前端展示层的门槛**，不改变任何业务校验：
 *    引擎本来就能处理 null（会走「数据缺口」分支），
 *    这里拦一道只是为了让用户先看到完整的结果，而不是一份满是「未填写」的报告。
 */

import { useMemo } from "react";

import { ArrowRight } from "lucide-react";

import { ProfileForm } from "@/components/left/profile-form";
import { cn } from "@/lib/utils";
import type { MerchantProfile } from "@/lib/types";

/**
 * 必填项：这 5 个直接决定诊断结论能不能落地。
 * 少一个，引擎对应的判断就会退化成「未填写 / 保守值」。
 */
const REQUIRED: { key: keyof MerchantProfile; label: string }[] = [
  { key: "avgTicket", label: "客单价" },
  { key: "costPerOrder", label: "每单直接成本" },
  { key: "soldOrders", label: "30 天售出" },
  { key: "redeemedOrders", label: "30 天核销" },
  { key: "monthlyBudget", label: "营销预算" },
];

export function ProfileOnboarding({
  profile,
  onChange,
  onRun,
  onFillDemo,
  busy,
}: {
  profile: MerchantProfile;
  onChange: (patch: Partial<MerchantProfile>) => void;
  onRun: () => void;
  onFillDemo: () => void;
  busy: boolean;
}) {
  const missing = useMemo(
    () => REQUIRED.filter((field) => profile[field.key] === null),
    [profile],
  );
  const filled = REQUIRED.length - missing.length;
  const ready = missing.length === 0;

  return (
    <div className="mx-auto max-w-3xl px-3 pb-24 pt-6 sm:px-4 sm:pt-9">
      {/* 两步指示 */}
      <div className="mb-3 flex items-center gap-2 text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
          <span className="grid size-4.5 place-items-center rounded-full bg-brand text-[10.5px] font-semibold text-white">
            1
          </span>
          填写经营画像
        </span>
        <span className="text-slate-300">/</span>
        <span className="inline-flex items-center gap-1.5 text-slate-400">
          <span className="grid size-4.5 place-items-center rounded-full bg-slate-300 text-[10.5px] font-semibold text-white">
            2
          </span>
          查看诊断结果
        </span>
      </div>

      {/* 大卡片：整页独占，不做模态浮层 */}
      <div className="tile overflow-hidden border border-black/5">
        <header className="border-b border-black/5 px-5 pb-5 pt-6 sm:px-8">
          {/* 用 h2 而不是 h1：H1 固定留给 TopBar 的产品名，
              这样标题层级永远是 H1(产品名) → H2(各分区)，和项目原有约定一致 */}
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-[23px]">
            先花 2 分钟，填一下你店里的经营数据
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-slate-600">
            诊断要用到你的真实数字，才不会给一份谁都能看的通用建议。带{" "}
            <b className="text-brand-ink">*</b> 的必填，其余不填也可以先看结果。
          </p>
        </header>

        <div className="px-5 pb-2 pt-4 sm:px-8">
          <ProfileForm profile={profile} onChange={onChange} variant="plain" />
        </div>

        {/* 底部操作条：必填进度 + 示例 + 主按钮 */}
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-black/5 bg-card/95 px-5 py-3.5 backdrop-blur sm:px-8">
          <div className="min-w-[150px] flex-1 sm:flex-none">
            <div className="text-[11.5px] text-slate-500">
              必填项 <b className="font-mono font-semibold text-slate-900 tnum">{filled}/{REQUIRED.length}</b>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-brand transition-[width] duration-300"
                style={{ width: `${(filled / REQUIRED.length) * 100}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onFillDemo}
            className="text-[12.5px] text-brand-ink underline underline-offset-4 hover:text-brand"
          >
            没有数据？填入示例
          </button>

          <button
            type="button"
            onClick={onRun}
            disabled={!ready || busy}
            className={cn(
              "ml-auto inline-flex h-11 min-w-[150px] items-center justify-center gap-1.5 rounded-xl px-5 text-sm font-medium transition-colors",
              ready && !busy
                ? "bg-brand-ink text-white hover:bg-brand"
                : "cursor-not-allowed bg-slate-200 text-slate-400",
            )}
            title={ready ? undefined : `还差：${missing.map((m) => m.label).join("、")}`}
          >
            开始诊断
            <ArrowRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {!ready ? (
        <p className="mt-2.5 px-1 text-[12px] text-slate-500" role="status">
          还差 {missing.length} 项必填：{missing.map((m) => m.label).join("、")}
        </p>
      ) : null}
    </div>
  );
}
