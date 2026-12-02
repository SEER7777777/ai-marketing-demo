"use client";

import { GLOSSARY } from "@/lib/glossary";

/**
 * 完整术语表：用原生的 <details> 折叠，不依赖任何组件库，手机上点得开。
 */
export function GlossaryPanel() {
  return (
    <details className="rounded-lg border border-border bg-card">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-slate-900 transition-colors hover:text-brand-ink">
        术语表 · 看不懂的词点这里
        <span className="ml-1 text-xs font-normal text-slate-500">（{GLOSSARY.length} 条）</span>
      </summary>
      <ul className="space-y-2 px-4 pb-4 text-xs">
        {GLOSSARY.map((entry) => (
          <li key={entry.key} className="border-t border-border pt-2">
            <div className="font-medium text-slate-900">
              {entry.key}
              <span className="ml-1 font-normal text-slate-500">{entry.fullName}</span>
            </div>
            <p className="mt-0.5 text-slate-600">{entry.plain}</p>
            <p className="mt-0.5 text-slate-500">例如：{entry.example}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}