"use client";

import { AutoTerm } from "@/components/auto-term";
import { Disclosure } from "@/components/disclosure";
import { SectionCard } from "@/components/section-card";
import { SourceChips } from "@/components/source-chips";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import type { ActionItem, MerchantProfile, Severity } from "@/lib/types";

const priorityLabel: Record<Severity, string> = {
  high: "优先做",
  medium: "可排期",
  low: "观察",
};

const priorityClass: Record<Severity, string> = {
  high: "bg-rose-100 text-rose-700",
  medium: "bg-amber-100 text-amber-800",
  low: "bg-slate-200 text-slate-700",
};

/**
 * 行动 Tab：原来「策略建议」和「行动清单」是两张卡，
 * 现在合并成一张 —— 策略的「为什么 / 预期作用」沉进每张行动卡的展开区。
 *
 * 合并的理由：商户要的是「谁·什么时候·做什么」，
 * 「为什么」是支撑材料，不该和动作平级占版面。
 */
export function ActionChecklist({
  actions,
  profile,
  activeSourceId,
  onSelectSource,
  checked,
  onCheckedChange,
}: {
  actions: ActionItem[];
  profile: MerchantProfile;
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
  /**
   * 勾选状态由父组件持有：Tab 切换会卸载面板组件，
   * 状态放在这里就会在切走再切回时被清空（已勾选的项会静默丢失）。
   */
  checked: Record<string, boolean>;
  onCheckedChange: (next: Record<string, boolean>) => void;
}) {
  const doneCount = actions.filter((item) => checked[item.id]).length;

  /** 导出为本地 Markdown：用 Blob 在浏览器里生成，不经过任何服务器 */
  const exportMarkdown = () => {
    const lines: string[] = [
      "# 抖音生活服务 AI 营销诊断 · 行动清单",
      "",
      `- 门店：${profile.storeName}`,
      `- 城市 / 行业：${profile.city} · ${profile.industry}`,
      `- 客单价：${profile.avgTicket === null ? "未填写" : `${profile.avgTicket} 元`} ｜ 每单变动成本：${
        profile.costPerOrder === null ? "未填写" : `${profile.costPerOrder} 元`
      } ｜ 毛利率（自动算）：${
        profile.grossMarginRate === null ? "未填写" : `${Math.round(profile.grossMarginRate * 1000) / 10}%`
      }`,
      `- 月抖音预算：${
        profile.monthlyBudget === null
          ? "未填写"
          : `${profile.monthlyBudget.toLocaleString("zh-CN")} 元`
      }`,
      `- 目标：${
        profile.goal.targetLiftRate === null
          ? "未填写"
          : `${profile.goal.metricLabel} 提升 ${Math.round(profile.goal.targetLiftRate * 100)}%`
      }`,
      `- 核销率：${profile.redemptionRate === null ? "未填写" : `${Math.round(profile.redemptionRate * 1000) / 10}%（由填写的数量自动计算）`}`,
      `- 复购率：${profile.repeatRate === null ? "未填写" : `${Math.round(profile.repeatRate * 1000) / 10}%（由填写的数量自动计算）`}`,
      `- 导出时间：${new Date().toLocaleString("zh-CN")}`,
      "",
      "> AI 建议仅供参考，不构成收益承诺。所有指标为模拟推算。",
      "",
      "## 行动清单",
      "",
      "| 完成 | 优先级 | 时间 | 负责人 | 动作 |",
      "| --- | --- | --- | --- | --- |",
      ...actions.map(
        (item) =>
          `| ${checked[item.id] ? "已完成" : "待办"} | ${priorityLabel[item.priority]} | ${item.timeframe} | ${item.owner} | ${item.title} |`,
      ),
      "",
      "## 明细",
      "",
      ...actions.flatMap((item) => {
        const block = [
          `### ${item.title}`,
          "",
          item.detail,
          "",
          `- 优先级：${priorityLabel[item.priority]}`,
          `- 负责人：${item.owner}`,
          `- 时间：${item.timeframe}`,
        ];
        if (item.rationale) block.push(`- 为什么这么做：${item.rationale}`);
        if (item.expectedEffect) block.push(`- 预期作用：${item.expectedEffect}`);
        block.push("");
        return block;
      }),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `营销诊断行动清单-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <SectionCard id="checklist" title="行动清单" hint={`已勾选 ${doneCount} / ${actions.length} 项`}>
      <div className="space-y-3 text-sm">
        <ul className="space-y-2">
          {actions.map((item) => (
            <li
              key={item.id}
              className="flex items-start gap-2 rounded-md border border-slate-200 p-2.5"
            >
              <Checkbox
                className="mt-0.5"
                aria-label={`标记「${item.title}」为已完成`}
                checked={checked[item.id] ?? false}
                onCheckedChange={(value) =>
                  onCheckedChange({ ...checked, [item.id]: value })
                }
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "font-medium text-slate-900",
                      checked[item.id] ? "text-slate-500 line-through" : "",
                    )}
                  >
                    {item.title}
                  </span>
                  <Badge className={priorityClass[item.priority]}>
                    {priorityLabel[item.priority]}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  <AutoTerm text={item.detail} />
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  负责人：{item.owner} · 时间：{item.timeframe}
                </p>

                {item.rationale || item.expectedEffect ? (
                  <Disclosure summary="为什么这么做 / 预期作用">
                    {item.rationale ? (
                      <p>
                        <span className="font-medium text-slate-700">为什么：</span>
                        <AutoTerm text={item.rationale} />
                      </p>
                    ) : null}
                    {item.expectedEffect ? (
                      <p>
                        <span className="font-medium text-slate-700">预期作用：</span>
                        <AutoTerm text={item.expectedEffect} />
                      </p>
                    ) : null}
                    <SourceChips
                      ids={item.sourceIds}
                      activeSourceId={activeSourceId}
                      onSelectSource={onSelectSource}
                    />
                  </Disclosure>
                ) : null}
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={exportMarkdown}>
            导出 Markdown
          </Button>
          <Button size="sm" variant="outline" onClick={() => onCheckedChange({})}>
            清空勾选
          </Button>
          <span className="text-xs text-slate-500">导出为本地文件，不上传任何数据</span>
        </div>
      </div>
    </SectionCard>
  );
}