/**
 * finish 工具：模型的「交卷」动作
 *
 * 【token 审计结论】这个 schema 曾经是最大的一笔开销：
 * 每个字段都带中文 description，而 problems / opportunities 又各用一次同一套结构，
 * 等于同一段说明被发送了两遍 × 每一轮都重发一次。
 *
 * 现在：字段描述全部去掉，说明统一挪到系统提示词的「交卷字段」一节。
 * 系统提示词本来就要每轮发送，但一段话只说一遍，比 12 个字段各说一遍便宜得多。
 */

import { DEFAULT_METRIC_KEYS, METRIC_KEYS } from "@/lib/engine/metrics";
import { FINDING_CATEGORIES } from "@/lib/types";
import type { ChatToolSpec } from "@/lib/ai/client";

export const FINISH_TOOL_NAME = "finish";

/**
 * 问题 / 机会点共用同一套字段（无 description，说明见系统提示词）
 *
 * 注意 metricKey 用 METRIC_KEYS（7 个）而不是 DEFAULT_METRIC_KEYS（4 个）：
 *   仪表盘只显示 4 格，但卡片可以配到全量 7 个指标
 *   （月预算 / 目标提升 / 毛利率 这 3 个不在仪表盘里）。
 *   用 DEFAULT_METRIC_KEYS 会让这 3 个指标永远选不到。
 */
const FINDING_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string" },
    title: { type: "string" },
    summary: { type: "string" },
    category: { type: "string", enum: [...FINDING_CATEGORIES] },
    metricKey: { type: "string", enum: [...METRIC_KEYS] },
    detail: { type: "string" },
    evidence: { type: "string" },
    severity: { type: "string", enum: ["high", "medium", "low"] },
    sourceIds: { type: "array", items: { type: "string" } },
  },
  required: ["id", "title", "detail", "evidence", "severity", "sourceIds"],
};

export const FINISH_TOOL_SPEC: ChatToolSpec = {
  type: "function",
  function: {
    name: FINISH_TOOL_NAME,
    description: "提交最终的营销诊断报告。信息够了就调用。",
    parameters: {
      type: "object",
      properties: {
        headline: { type: "string" },
        metrics: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", enum: [...DEFAULT_METRIC_KEYS] },
              tone: { type: "string", enum: ["good", "warn", "bad", "neutral"] },
              hint: { type: "string" },
            },
            required: ["key", "tone", "hint"],
          },
        },
        summary: { type: "array", items: { type: "string" } },
        problems: { type: "array", items: FINDING_SCHEMA },
        opportunities: { type: "array", items: FINDING_SCHEMA },
        risks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              detail: { type: "string" },
              sourceIds: { type: "array", items: { type: "string" } },
            },
            required: ["id", "title", "detail", "sourceIds"],
          },
        },
        dataGaps: { type: "array", items: { type: "string" } },
      },
      required: [
        "headline",
        "metrics",
        "summary",
        "problems",
        "opportunities",
        "risks",
        "dataGaps",
      ],
      additionalProperties: false,
    },
  },
};