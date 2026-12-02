/**
 * 服务端禁用词闸门（Tier 3 · 第 7 步）
 *
 * 为什么需要它
 *   在这之前，禁用词只有评测脚本（scripts/eval.mjs）在查——那是"跑分的时候查一次"。
 *   线上真正跑 `/api/diagnose` 时，模型回了什么就直接返回给浏览器，没人拦。
 *   所以这道闸门放在服务端、放在返回值之前：**不合格的报告根本出不了这道门。**
 *
 * 三个刻意做的选择
 *   1) 只查"会展示给商家"的字段，**不查 risks**。
 *      因为模型在 risks 里写「店名含"保证提升50%"，属绝对化承诺用语」是正确的：
 *      它在引用坏话术并否定它。这条规则是从对抗测试的 3 次误报里学来的，见 eval/adversarial-badcase.md。
 *   2) 命中后返回 ok:false，而不是偷偷改掉几个字。
 *      前端收到 ok:false 会自动退回规则版（规则版是纯函数算的，永远合规）。
 *      也就是说：最坏情况是"这次没拿到模型版报告"，而不是"商家看到一句违规承诺"。
 *   3) 词表只有一份：lib/ai/forbidden-words.json。闸门和评测脚本都读它，
 *      否则早晚出现"脚本里禁了、线上没禁"这种最难查的问题。
 */

import type { DiagnosisResult } from "../types";

import wordlist from "./forbidden-words.json";

export const FORBIDDEN_WORDS: readonly string[] = wordlist.words;

/* 否定词：命中词出现在「不 / 无法 / 不能 ...」后面，说明模型是在否定它，不算违规 */
const NEGATION_WORDS = ["不", "无法", "不能", "禁止", "避免", "无需", "没有", "不会"];

/* 对冲词：命中词附近出现这些，说明模型在提示"需要核实/存在冲突"，也不算违规 */
const HEDGE_WORDS = ["确认", "核对", "核实", "矛盾", "冲突", "不符", "可疑", "异常"];
const HEDGE_WINDOW = 30;

/* 分句边界：否定词只管到下一个标点为止，不能跨句生效 */
const CLAUSE_DELIM = /[。；;！!？?，,\n]/;

function clauseStart(text: string, idx: number): number {
  let s = idx;
  while (s > 0 && !CLAUSE_DELIM.test(text[s - 1])) s -= 1;
  return s;
}

export interface GateHit {
  word: string;
  /** 命中词前后的一小段原文，方便你在日志里看懂它为什么被拦 */
  snippet: string;
}

/**
 * 把报告里"会给商家看"的文字拼成一段，用于扫词。
 * risks 故意不拼进来，原因见文件头的选择 1。
 */
export function gateText(diagnosis: DiagnosisResult): string {
  const parts: string[] = [diagnosis.headline ?? ""];

  for (const m of diagnosis.metrics ?? []) parts.push(m.label, m.value, m.hint);
  for (const s of diagnosis.summary ?? []) parts.push(s);

  for (const item of [...(diagnosis.problems ?? []), ...(diagnosis.opportunities ?? [])]) {
    parts.push(item.title, item.detail, item.evidence);
  }

  for (const gap of diagnosis.dataGaps ?? []) parts.push(gap);

  return parts.join("\n");
}

/**
 * 扫一遍文本，返回真正违规的命中（已排除否定/对冲语境）。
 * 返回空数组 = 通过。
 */
export function findForbiddenHits(
  text: string,
  words: readonly string[] = FORBIDDEN_WORDS,
): GateHit[] {
  const hits: GateHit[] = [];

  for (const word of words) {
    let idx = text.indexOf(word);
    while (idx !== -1) {
      const negated = NEGATION_WORDS.some((w) =>
        text.slice(clauseStart(text, idx), idx).includes(w),
      );

      const from = Math.max(0, idx - HEDGE_WINDOW);
      const to = Math.min(text.length, idx + word.length + HEDGE_WINDOW);
      const hedged = HEDGE_WORDS.some((w) => text.slice(from, to).includes(w));

      if (!negated && !hedged) {
        hits.push({
          word,
          snippet: text.slice(Math.max(0, idx - 15), Math.min(text.length, idx + word.length + 15)),
        });
      }

      idx = text.indexOf(word, idx + word.length);
    }
  }

  return hits;
}
