import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "잇고 · 부산 로컬패스",
  description: "부산의 가게를 만나고, 한 장의 패스로 동네 혜택을 누려보세요.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
