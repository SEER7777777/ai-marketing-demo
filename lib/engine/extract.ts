/**
 * 从渠道备注里抽出追问槽位（纯函数，不调模型）。
 *
 * 两条原则：
 * 1) 只在有把握时填，认不出来就返回 undefined —— 让追问照旧发生，不许替用户猜。
 * 2) 不修改传进来的对象，永远返回新对象。
 */

import { SLOT_DEFINITIONS } from "@/lib/engine/followup";
import type { ChannelId, MerchantProfile } from "@/lib/types";

/** 三个追问槽位的取值 */
type SlotPatch = Partial<
  Pick<MerchantProfile, "creatorHistory" | "livestreamFreq" | "weeklyContentCount">
>;

/** 每个槽位对应回哪个渠道：用来显示「这条是从哪句备注读出来的」 */
export const SLOT_SOURCE_CHANNEL: Record<keyof SlotPatch, ChannelId> = {
    creatorHistory: "creator",
    livestreamFreq: "livestream",
    weeklyContentCount: "content",
  };

/** 某个槽位允许的取值：直接从追问题库的选项里取，避免「两处定义不同步」 */
function allowedValues(field: keyof SlotPatch): (string | number)[] {
  const slot = SLOT_DEFINITIONS.find((item) => item.field === field);
  return slot ? slot.options.map((option) => option.value) : [];
}

/** 从「达人探店」的备注文案判断合作历史；认不出来返回 undefined */
function readCreatorHistory(note: string): MerchantProfile["creatorHistory"] | undefined {
  const text = note.trim();
  if (!text) return undefined;

  /* 顺序很重要：先排除「没合作」，再判断「稳定」。
     特别注意：备注里写的是「内容质量不稳定」，里面也有"稳定"两个字，
     所以要先记下有没有"不稳定"，避免把「不稳定」误读成「稳定」。 */
  if (/没(?:有)?合作|未合作|没做过|没找过/.test(text)) return "none";

  const hasUnstable = /不稳定/.test(text);
  if (!hasUnstable && /稳定|长期|持续|常年|一直/.test(text)) return "ongoing";

  /* 「合作 6 位」这种带数字的写法：3 位及以上算稳定，1-2 位算试过几次 */
  const matched = text.match(/合作\s*(\d+)\s*位/);
  if (matched) {
    const count = Number(matched[1]);
    if (count >= 3) return "ongoing";
    if (count >= 1) return "tried_few";
  }

  if (/试过|试了|几次|试水|零星/.test(text)) return "tried_few";

  return undefined;
}

/** 从「直播」渠道的备注判断频次 */
function readLivestreamFreq(note: string): MerchantProfile["livestreamFreq"] | undefined {
  const text = note.trim();
  if (!text) return undefined;

  if (/没(?:有)?做(?:过)?直播|未直播|没播过|没有直播|不做直播/.test(text)) return "none";
  if (/每周/.test(text)) return "weekly";
  /* 要求「每月」和「场」挨得比较近，避免把「每月预算 4000」也当成直播频次 */
  if (/每月.{0,10}场/.test(text)) return "monthly";

  return undefined;
}

/** 从「短视频自运营」渠道的备注判断每周内容条数 */
function readContentCount(note: string): number | undefined {
  const text = note.trim();
  if (!text) return undefined;

  /* "每周 2-3 条" / "每周 3 条" 都认；区间取上限（说 2-3 条，就按 3 条算） */
  const matched = text.match(/每周\s*(\d+)(?:\s*[-~至到]\s*(\d+))?\s*条/);
  if (!matched) return undefined;

  const upper = Number(matched[2] ?? matched[1]);

  /* 只有能对上题库档位（0 / 3 / 5）才填，否则留空让用户自己确认 */
  return allowedValues("weeklyContentCount").map(Number).includes(upper) ? upper : undefined;
}

/** 主入口：从画像的渠道备注里抽出槽位值 */
export function extractSlots(profile: MerchantProfile): SlotPatch {
  const noteOf = (id: ChannelId) =>
    profile.channels.find((channel) => channel.id === id)?.note ?? "";

  const creatorHistory = readCreatorHistory(noteOf("creator"));
  const livestreamFreq = readLivestreamFreq(noteOf("livestream"));
  const weeklyContentCount = readContentCount(noteOf("content"));

  return {
    ...(creatorHistory !== undefined ? { creatorHistory } : {}),
    ...(livestreamFreq !== undefined ? { livestreamFreq } : {}),
    ...(weeklyContentCount !== undefined ? { weeklyContentCount } : {}),
  };
}

/** 把抽出来的值合并进画像：用户已经填过的值优先，绝不被覆盖 */
export function withExtractedSlots(profile: MerchantProfile): MerchantProfile {
  const guess = extractSlots(profile);
  const merged: MerchantProfile = { ...profile };

  if (merged.creatorHistory === null && guess.creatorHistory !== undefined) {
    merged.creatorHistory = guess.creatorHistory;
  }
  if (merged.livestreamFreq === null && guess.livestreamFreq !== undefined) {
    merged.livestreamFreq = guess.livestreamFreq;
  }
  if (merged.weeklyContentCount === null && guess.weeklyContentCount !== undefined) {
    merged.weeklyContentCount = guess.weeklyContentCount;
  }

  return merged;
}