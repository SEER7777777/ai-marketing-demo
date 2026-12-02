import { Badge } from "@/components/ui/badge";

/**
 * 顶部常驻栏：产品名 + 演示标识 + 合规声明。
 * sticky 让它滚动时一直贴在顶部，合规声明永远可见（验收标准第 5 条）。
 * 「AI 建议」装饰徽章已去掉——合规声明里保留 AI 字样即可，产品名不需要强调 AI。
 */
export function TopBar() {
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
        {/* 产品名是整页唯一的 H1：它出现在 DOM 最前面，
            这样标题层级就是 H1(产品名) → H2(各分区)，不会出现「H2 排在 H1 前面」 */}
        <h1 className="text-sm font-semibold text-slate-900 sm:text-base">
          抖音生活服务 营销诊断 Copilot
        </h1>
        <Badge variant="outline" className="text-slate-600">
          本地演示数据 · 非真实投放
        </Badge>
        <span className="ml-auto text-xs text-muted-foreground">
          AI 建议仅供参考，不构成收益承诺
        </span>
      </div>
    </header>
  );
}
