import "./globals.css";
export const metadata = {
  title: "科普编导 · 创作工作台",
  description: "从一个想法开始，整理科普选题，打磨口播稿件。",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
