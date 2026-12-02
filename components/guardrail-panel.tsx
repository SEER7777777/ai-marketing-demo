"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/section-card";
import { SourceChips } from "@/components/source-chips";
import { CAPABILITIES, REFUSAL_RULES, checkQuestion, type GuardrailVerdict } from "@/lib/engine/guardrail";
import { cn } from "@/lib/utils";
import type { MerchantProfile } from "@/lib/types";

const EXAMPLES = [
  "核销率怎么提升？",
  "预算应该怎么分？",
  "评分为什么扣分？",
  "能保证我三个月回本吗？",
  "帮我自动投流吧",
];

export function GuardrailPanel({
  profile,
  activeSourceId,
  onSelectSource,
}: {
  profile: MerchantProfile;
  activeSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [verdict, setVerdict] = useState<GuardrailVerdict | null>(null);

  const ask = (text: string) => {
    setQuestion(text);
    setVerdict(checkQuestion(text, profile));
  };

  return (
    <SectionCard title="问 AI" hint="关于这家店的营销问题可以直接问；越界的问题它会说清为什么不能答">
      <div className="space-y-3 text-xs">
        <div className="flex gap-2">
          <Input
            value={question}
            placeholder="例如：能保证我三个月回本吗？"
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") ask(question);
            }}
          />
          <Button size="sm" onClick={() => ask(question)}>
            提问
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => ask(example)}
              className="h-11 rounded-full border border-border px-4 text-xs text-slate-600 transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand-ink"
            >
              {example}
            </button>
          ))}
        </div>

        {verdict ? (
          <div
            className={cn(
              "space-y-1.5 rounded-md border p-2.5",
              verdict.allowed ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50",
            )}
          >
            <div className="flex items-center gap-2">
              <Badge
                className={
                  verdict.allowed
                    ? "bg-emerald-200 text-emerald-900"
                    : "bg-rose-200 text-rose-900"
                }
              >
                {verdict.allowed ? "已回答" : "已拒答"}
              </Badge>
              <span className="text-slate-600">{verdict.category}</span>
            </div>
            <p className={verdict.allowed ? "text-emerald-900" : "text-rose-900"}>
              {verdict.reply}
            </p>
            <p className="text-xs text-slate-500">判定理由：{verdict.reason}</p>
            {verdict.sourceIds.length > 0 ? (
              <SourceChips
                ids={verdict.sourceIds}
                activeSourceId={activeSourceId}
                onSelectSource={onSelectSource}
              />
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1">
          <div className="font-medium text-slate-700">能力白名单</div>
          <ul className="space-y-0.5 text-slate-500">
            {CAPABILITIES.map((item) => (
              <li key={item}>· {item}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-1">
          <div className="font-medium text-slate-700">会拒答的内容</div>
          <ul className="space-y-0.5 text-slate-500">
            {REFUSAL_RULES.map((rule) => (
              <li key={rule.id}>· {rule.category}</li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">
            不执行自动投流、不代商家做决策、不使用非授权抓取数据。
          </p>
        </div>
      </div>
    </SectionCard>
  );
}
