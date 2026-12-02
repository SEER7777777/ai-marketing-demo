"use client";

import { Badge } from "@/components/ui/badge";
import { SectionCard } from "@/components/section-card";
import { SourceChips } from "@/components/source-chips";
import type { DiagnosisFinding, DiagnosisResult, Severity, Tone } from "@/lib/types";
import { AutoTerm } from "@/components/auto-term";
import { Disclosure } from "@/components/disclosure";
import { toneBadge } from "@/lib/tone";

const severityLabel: Record<Severity, string> = {
  high: "高优先级",
  medium: "中优先级",
  low: "低优先级",
};

const severityTone: Record<Severity, Tone> = {
  high: "bad",
  medium: "warn",
  low: "neutral",
};

/**
 * 诊断 Tab：只放证据层
 * 一句话结论和四个指标已经上移到 Hero 区，这里不再重复。
 */
export function DiagnosisReport({
  diagnosis,
  activeSourceId,
  onSelectSource,
}: {
  diagnosis: DiagnosisResult;
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
}) {
  return (
    <SectionCard
      id="diagnosis"
      title="诊断明细"
      hint="点「查看依据与来源」可以看到每个数字的出处"
    >
      <div className="space-y-4 text-sm">
        <Disclosure summary={`看详细对比（${diagnosis.summary.length} 条）`}>
          <ul className="space-y-1">
            {diagnosis.summary.map((line) => (
              <li key={line}>
                · <AutoTerm text={line} />
              </li>
            ))}
          </ul>
        </Disclosure>

        <Group title={`最该先解决的 ${diagnosis.problems.length} 件事`}>
          {diagnosis.problems.map((finding, index) => (
            <Finding
              key={finding.id}
              index={index + 1}
              finding={finding}
              activeSourceId={activeSourceId}
              onSelectSource={onSelectSource}
            />
          ))}
          <OmittedNote count={diagnosis.omitted?.problems} kind="问题" />
        </Group>

        <Group title={`可以马上抓的 ${diagnosis.opportunities.length} 个机会`}>
          {diagnosis.opportunities.map((finding, index) => (
            <Finding
              key={finding.id}
              index={index + 1}
              finding={finding}
              activeSourceId={activeSourceId}
              onSelectSource={onSelectSource}
            />
          ))}
          <OmittedNote count={diagnosis.omitted?.opportunities} kind="机会" />
        </Group>

        <Group title="要留意的风险">
          <ul className="space-y-2">
            {diagnosis.risks.map((risk) => (
              <li key={risk.id} className="rounded-md border border-slate-200 p-2.5">
                <div className="font-medium text-slate-900">{risk.title}</div>
                <Disclosure summary="查看依据与来源">
                  <AutoTerm text={risk.detail} />
                  <SourceChips
                    ids={risk.sourceIds}
                    activeSourceId={activeSourceId}
                    onSelectSource={onSelectSource}
                  />
                </Disclosure>
              </li>
            ))}
          </ul>
        </Group>

        <Group title="哪些数据还不够">
          <ul className="space-y-1 text-xs text-slate-600">
            {diagnosis.dataGaps.map((gap) => (
              <li key={gap}>· {gap}</li>
            ))}
          </ul>
        </Group>
      </div>
    </SectionCard>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-slate-500">{title}</div>
      {children}
    </div>
  );
}

/**
 * 提示「还有几条被截掉了」。
 *
 * 之前这些条目是完全不显示、也不提的：商家看到「最该先解决的 3 件事」
 * 会认为问题就这 3 个，而引擎其实还算出了别的、只是没有位子。
 * 最多显示 3 条是产品决定（避免信息过载），但不告诉用户有遗漏是信息隐瞒。
 *
 * 只显示条数，不展开内容：展开就需要给这几条也配指标卡和来源，
 * 而现在引擎没给它们算这些，硬凑等于在 UI 层伪造。
 */
function OmittedNote({ count, kind }: { count?: number; kind: string }) {
  if (!count || count <= 0) return null;
  return (
    <p className="pt-1 text-xs text-slate-500">
      另有 {count} 条{kind}已完成判定但未显示（只展示优先级最高的 3 条）。
    </p>
  );
}

function Finding({
  index,
  finding,
  activeSourceId,
  onSelectSource,
}: {
  index: number;
  finding: DiagnosisFinding;
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
}) {
  return (
    <div className="rounded-md border border-slate-200 p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium text-slate-900">
          {index}. {finding.title}
        </div>
        <Badge className={toneBadge[severityTone[finding.severity]]}>
          {severityLabel[finding.severity]}
        </Badge>
      </div>
      <p className="mt-1 text-xs text-slate-600">
        <AutoTerm text={finding.detail} />
      </p>
      <Disclosure summary="查看依据与来源">
        <span className="font-medium text-slate-700">这个数字怎么来的：</span>
        <AutoTerm text={finding.evidence} />
        <SourceChips
          ids={finding.sourceIds}
          activeSourceId={activeSourceId}
          onSelectSource={onSelectSource}
        />
      </Disclosure>
    </div>
  );
}