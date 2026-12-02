/**
 * v1 提示词（冻结版）
 *
 * 这里故意**不复制一份** prompt.ts 的正文。
 * 原因：复制就会漂移——以后有人改了 prompt.ts、忘了改这份 v1，
 * 你的对照实验就会变成"v2 对比一个根本不存在的 v1"，而且没有任何报错提醒你。
 *
 * 所以约定是：
 *   - `lib/ai/prompt.ts` 从今天起冻结为 v1，内容不再改动；
 *   - 任何新想法都写进 `v2.ts`；
 *   - 这个文件只是给"版本"这个概念一个落脚点，让 `v2.ts` 能说"我在 v1 的基础上加了什么"。
 */

export * from "../prompt";
export { PROMPT_VERSION as version } from "../prompt";
