import type { MerchantProfile, MissingSlot, SlotField } from "@/lib/types";

/**
 * 追问题库。真实产品里这段会由 LLM 生成，这里先用固定规则，
 * 好处是：演示时行为 100% 可预测，不会因为网络或模型波动翻车。
 */
export const SLOT_DEFINITIONS: MissingSlot[] = [
  {
    field: "creatorHistory",
    question: "过去 3 个月，你和探店达人的合作情况是？",
    why: "达人投放的效果很依赖历史合作经验，这一项缺失会让「达人策略」的置信度下降。",
    options: [
      { label: "没合作过", value: "none" },
      { label: "试过几次，没持续", value: "tried_few" },
      { label: "一直在稳定合作", value: "ongoing" },
    ],
  },
  {
    field: "livestreamFreq",
    question: "目前直播的频次大概是？",
    why: "直播频次决定能否用直播间承接核销，直接影响预算分配建议。",
    options: [
      { label: "没做过直播", value: "none" },
      { label: "每月 1-3 场", value: "monthly" },
      { label: "每周都有", value: "weekly" },
    ],
  },
  {
    field: "weeklyContentCount",
    question: "门店账号每周能稳定产出几条短视频？",
    why: "内容产能决定是「自己拍」还是「找达人代产」，也影响执行难度评分。",
    options: [
      { label: "1 条以下", value: 0 },
      { label: "2-3 条", value: 3 },
      { label: "4 条以上", value: 5 },
    ],
  },
];

/** 只返回「还没回答」的槽位，顺序就是提问顺序 */
export function getMissingSlots(profile: MerchantProfile): MissingSlot[] {
  return SLOT_DEFINITIONS.filter((slot) => {
    const value = profile[slot.field];
    return value === null || value === undefined;
  });
}

/** 把用户选的值包装成可提交的 patch（显式写 switch，TS 才能确定字段类型） */
export function toPatch(
  field: SlotField,
  value: string | number | null,
): Partial<MerchantProfile> {
  switch (field) {
    case "creatorHistory":
      return { creatorHistory: value as MerchantProfile["creatorHistory"] };
    case "livestreamFreq":
      return { livestreamFreq: value as MerchantProfile["livestreamFreq"] };
    case "weeklyContentCount":
      return { weeklyContentCount: value === null ? null : Number(value) };
  }
}

/** 把当前值翻译成选项文案，用于回显 */
export function answerLabel(slot: MissingSlot, profile: MerchantProfile): string {
  const raw = profile[slot.field];
  if (raw === null || raw === undefined) return "未填写";
  const option = slot.options.find((o) => String(o.value) === String(raw));
  return option ? option.label : String(raw);
}