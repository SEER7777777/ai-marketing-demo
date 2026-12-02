/**
 * 空值兜底：商家没填的字段是 null，但计算不能中断。
 * 统一在这里转换，避免每个引擎各写一套 ?? 0。
 */
export function num(value: number | null | undefined, fallback = 0): number {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
