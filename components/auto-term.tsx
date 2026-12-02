"use client";

import { Fragment } from "react";

import { Term } from "@/components/term";
import { GLOSSARY } from "@/lib/glossary";

/** 转义正则特殊字符，避免术语里的符号破坏匹配 */
function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 长词优先，避免「核销率」被「核销」先匹配掉 */
const TERM_KEYS = [...GLOSSARY]
  .map((entry) => entry.key)
  .sort((a, b) => b.length - a.length);

const TERM_PATTERN = new RegExp(`(${TERM_KEYS.map(escapeRegExp).join("|")})`, "g");

/**
 * 自动给一段文字里的术语加上可点击的解释。
 * 引擎产出的文案都是普通字符串，用它包一层，就不用一处处手写 <Term>。
 */
export function AutoTerm({ text, className }: { text: string; className?: string }) {
  const parts = text.split(TERM_PATTERN);
  return (
    <span className={className}>
      {parts.map((part, index) =>
        TERM_KEYS.includes(part) ? (
          <Term key={`${part}-${index}`} k={part} />
        ) : (
          <Fragment key={`text-${index}`}>{part}</Fragment>
        ),
      )}
    </span>
  );
}