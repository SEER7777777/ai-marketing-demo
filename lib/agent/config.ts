/**
 * Agent 的护栏参数
 *
 * 这里只放「数字」，不读 process.env、不引任何库。
 * 原因：这个文件前端也会 import，读环境变量在浏览器里拿不到值，
 * 容易变成「明明配了却说不配」的调试陷阱。
 * 模型名、超时之类的服务端配置，仍然留在 lib/ai/client.ts 里。
 */

export const AGENT_LIMITS = {
  /** 最多几轮模型往返（含工具调用轮），超过就降级 */
  maxRounds: 6,
  /** 一次诊断里最多调几次工具，防止空转 */
  maxToolCalls: 10,
  /**
   * token 硬上限，超过直接降级，防止烧钱。
   *
   * 为什么从 40000 提到 80000（2026-11-29，有实测依据）：
   *   旧值是从单次版继承来的，没按 Agent 链路重新估过，和 maxRounds 不自洽。
   *   实测 scripts/eval-agent.mjs --complete 7 条：每轮约 11,400 token，
   *   中位 40,975，4 条（57%）超过 40000 被降级。
   *   6 轮 × 11,400 ≈ 68,000，原值 40000 从数学上就装不下 6 轮。
   *   新值 = 6 轮估算 68,000 × 1.17 余量 ≈ 80,000，与 maxRounds: 6 配套。
   */
  tokenBudget: 80000,
  /**
   * 整体超时（毫秒），超过就降级。
   *
   * 和 tokenBudget 一起改的原因：4 轮实测 60-78 秒，6 轮预计 100-120 秒，
   * 原值 120000 会让超时先于 token 预算触发，单独放宽 token 没有意义。
   *
   * 注意：改了这里必须同步改 app/api/agent/route.ts 与 resume/route.ts
   * 的 maxDuration，否则 180 秒在部署环境中达不到（那边是硬闸）。
   */
  timeoutMs: 180000,
  /** Critic 打回后最多允许改几次 */
  maxReviseRounds: 1,
} as const;

export type AgentLimits = typeof AGENT_LIMITS;