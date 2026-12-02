/**
 * v3 提示词 = v2 + 文末追加的「严重度定档口径」
 *
 * 为什么是追加而不是重写：沿用 v2 的做法（见 v2.ts 顶部注释）——
 * A/B 实验要能说清"到底改了什么"。v3 只解决一个问题，diff 就只有一个追加段落。
 *
 * 这版解决的实际问题：
 *   v1/v2 的格式说明里，severity 只写了可选值（high | medium | low），
 *   没写什么情况算 high。结果是模型凭"听起来严不严重"打分，和规则版引擎
 *   （diagnose.ts 里人工拍的档位）口径不一致，同一家店两版结论分叉，
 *   而系统里没有任何检查会发现这件事。
 *
 *   现在把 lib/severity.ts 里的口径原样接进来 —— 不另写一份文字，
 *   所以以后改口径只改一个地方，模型和引擎自动同步。
 *
 * 注意：这里只追加"判断口径"，没有改任何字段名、字段顺序、格式要求，
 * 所以 validateDiagnosis 不需要跟着改。
 */

import type { Source } from "@/lib/types";

import { buildSeverityPromptBlock } from "@/lib/severity";

import { buildSystemPrompt as buildV2System, buildUserPrompt as buildV2User } from "./v2";

export const version = "v3";

/**
 * 追加段落。
 *
 * 单独 export 是为了让 test-prompts.cjs 能直接断言"v3 = v2 + 这一段"，
 * 并且能检查这段确实来自 lib/severity.ts（口径没被抄成第二份）。
 */
export const V3_APPENDIX = `

${buildSeverityPromptBlock()}`;

export function buildSystemPrompt(sources: Source[]): string {
  return buildV2System(sources) + V3_APPENDIX;
}

export const buildUserPrompt = buildV2User;
