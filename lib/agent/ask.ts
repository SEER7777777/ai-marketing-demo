/**
 * ask_merchant：Agent 的「提问」动作
 *
 * 一条铁律：模型能决定「问哪一项、怎么措辞」，但决定不了「能问什么」。
 * 可问范围由 SLOT_DEFINITIONS 白名单锁死，选项也由产品给 ——
 * 因为答案必须能回填进 MerchantProfile，后续所有引擎才吃得到。
 */

import type { ChatToolSpec } from "@/lib/ai/client";
import { SLOT_DEFINITIONS } from "@/lib/engine/followup";
import type { MerchantProfile, SlotField } from "@/lib/types";

export const ASK_TOOL_NAME = "ask_merchant";

export interface AskRequest {
  field: SlotField;
  question: string;
  why: string;
}

export const ASK_TOOL_SPEC: ChatToolSpec = {
  type: "function",
  function: {
    name: ASK_TOOL_NAME,
    description:
      "缺少关键信息、且无法从已有数据推断时，向商家提一个问题。" +
      "只有在这个答案会明显改变结论时才问；不要为了免责而提问。一次只问一个问题。" +
      "选项由系统提供，你不需要给出选项。",
    parameters: {
      type: "object",
      properties: {
        field: {
          type: "string",
          enum: SLOT_DEFINITIONS.map((slot) => slot.field),
          description:
            "要问哪一项。每一项的可选答案固定如下，你写的问题必须能被这些选项直接回答：\n" +
            SLOT_DEFINITIONS.map(
              (slot) => `- ${slot.field}：${slot.options.map((option) => option.label).join(" / ")}`,
            ).join("\n"),
        },
        question: {
          type: "string",
          description: "给商家看的问题，要结合这家店的上下文，别照抄字段名",
        },
        why: {
          type: "string",
          description: "为什么要问这一项（一句人话，告诉商家答了会改变什么）",
        },
      },
      required: ["field", "question", "why"],
      additionalProperties: false,
    },
  },
};

/** 把模型的入参收敛成合法请求；field 不在白名单就直接判失败 */
export function parseAskRequest(args: unknown): AskRequest | null {
  if (typeof args !== "object" || args === null) return null;

  const record = args as Record<string, unknown>;
  const rawField = typeof record.field === "string" ? record.field : "";
  const definition = SLOT_DEFINITIONS.find((slot) => slot.field === rawField);
  if (!definition) return null;

  const question =
    typeof record.question === "string" && record.question.trim().length > 0
      ? record.question.trim()
      : definition.question;
  const why =
    typeof record.why === "string" && record.why.trim().length > 0
      ? record.why.trim()
      : definition.why;

  return { field: definition.field, question, why };
}

/** 选项永远由题库给，不让模型发明 */
export function buildPending(request: AskRequest): {
  question: string;
  why: string;
  options: { label: string; value: string }[];
} {
  const definition = SLOT_DEFINITIONS.find((slot) => slot.field === request.field);
  const options = (definition?.options ?? []).map((option) => ({
    label: option.label,
    value: String(option.value),
  }));
  return { question: request.question, why: request.why, options };
}

/** 校验商家给的答案是否属于该字段的合法值 */
export function isValidAnswer(field: SlotField, value: string): boolean {
  const definition = SLOT_DEFINITIONS.find((slot) => slot.field === field);
  if (!definition) return false;
  return definition.options.some((option) => String(option.value) === value);
}

/** 字段的中文名 */
const FIELD_LABELS: Record<SlotField, string> = {
  creatorHistory: "达人合作历史",
  livestreamFreq: "直播频次",
  weeklyContentCount: "每周内容条数",
};

export function slotLabel(field: SlotField): string {
  return FIELD_LABELS[field];
}

/** 选项值 → 选项文案（回灌给模型时用中文，模型理解更稳） */
export function optionLabel(field: SlotField, value: string): string {
  const definition = SLOT_DEFINITIONS.find((slot) => slot.field === field);
  const option = definition?.options.find((item) => String(item.value) === value);
  return option?.label ?? value;
}

/** 当前画像里还缺哪些关键项 */
export function missingSlotFields(profile: MerchantProfile): SlotField[] {
  const missing: SlotField[] = [];
  if (profile.creatorHistory === null || profile.creatorHistory === undefined) {
    missing.push("creatorHistory");
  }
  if (profile.livestreamFreq === null || profile.livestreamFreq === undefined) {
    missing.push("livestreamFreq");
  }
  if (profile.weeklyContentCount === null || profile.weeklyContentCount === undefined) {
    missing.push("weeklyContentCount");
  }
  return missing;
}