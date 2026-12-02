/**
 * 提示词版本注册表（Tier 3 · 第 8 步）
 *
 * 作用只有一个：**让"用哪个版本的 prompt"变成一个可以传的参数，而不是写死的常量。**
 *
 * 有了它，三件事才有可能：
 *   1) 对照实验：同一个画像，v1 跑一遍、v2 跑一遍，比通过率和耗时；
 *   2) 回滚：v2 出问题，改一个环境变量就退回 v1，不用改代码、不用重新构建；
 *   3) 溯源：每次返回的 meta.promptVersion 记下真实用的是哪版，CSV 里就能按版本分组。
 *
 * 注意：这里没有"最新版"的概念。默认版本由 DEFAULT_PROMPT_VERSION 指定，
 * 想升默认版本必须手动改这一行——这是故意的，版本切换应该是显式动作。
 */

import type { Source } from "@/lib/types";

import * as v1 from "./v1";
import * as v2 from "./v2";
import * as v3 from "./v3";

export interface PromptModule {
  version: string;
  buildSystemPrompt: (sources: Source[]) => string;
  buildUserPrompt: typeof v1.buildUserPrompt;
}

export const PROMPTS: Record<string, PromptModule> = { v1, v2, v3 };

/**
 * 默认用哪一版。改这里之前先跑一遍 eval-ab，别凭感觉升。
 *
 * v3 = v2 + 严重度定档口径（只追加，不改字段和格式）。
 * 升到 v3 的原因：v1/v2 只告诉模型"可以填 high/medium/low"，没说什么算 high，
 * 导致模型版严重度和规则版引擎口径不一致，且系统内没有任何检查能发现。
 * 回滚方式：把这个值改回 "v1"，或用环境变量 LLM_PROMPT_VERSION=v1。
 */
export const DEFAULT_PROMPT_VERSION = "v3";

export function isPromptVersion(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(PROMPTS, value);
}

/**
 * 按版本号取提示词。传了不存在的版本会退回默认版，并且不报错——
 * 因为这条路径在线上请求里，宁可退回 v1 也不能让整次诊断挂掉。
 */
export function getPrompt(version?: string | null): PromptModule {
  if (version && isPromptVersion(version)) return PROMPTS[version];
  return PROMPTS[DEFAULT_PROMPT_VERSION];
}


/** 决定这次用哪一版：显式覆盖 > 环境变量 > 默认版本 */
export function resolvePromptVersion(override?: string | null): string {
  if (override && isPromptVersion(override)) return override;

  const fromEnv = process.env.LLM_PROMPT_VERSION?.trim();
  if (fromEnv) {
    if (isPromptVersion(fromEnv)) return fromEnv;
    console.warn(`[prompt] LLM_PROMPT_VERSION="${fromEnv}" 不存在，已退回 ${DEFAULT_PROMPT_VERSION}`);
  }

  return DEFAULT_PROMPT_VERSION;
}

export function getActivePrompt(override?: string | null): PromptModule {
  return getPrompt(resolvePromptVersion(override));
}