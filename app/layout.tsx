import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "抖音生活服务 营销诊断 Copilot",
  description: "面向抖音生活服务中小商家的营销诊断与行动建议工具（演示版，数据为模拟）",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
