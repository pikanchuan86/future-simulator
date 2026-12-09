import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/geist-latin.woff2",
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/geist-mono-latin.woff2",
  variable: "--font-geist-mono",
  display: "swap",
});

const displaySans = localFont({
  src: "./fonts/noto-sans-sc-title.ttf",
  variable: "--font-jianlian-display",
  weight: "600",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["PingFang SC", "Microsoft YaHei", "sans-serif"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#f7f9fc",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://jianlian.site"),
  title: {
    default: "建联 · 紫微天机",
    template: "%s · 建联",
  },
  description:
    "建联 · 紫微天机：确定性紫微斗数交互活盘（真太阳时、多流派四化、SVG 飞星连线、五层运限叠盘）+ 本机 AI 盘面深度断事与应验复盘。",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "建联 · 未来模拟器",
    description: "把未来问题变成可复盘预测。看路径、概率、依据、反证信号和复盘时间。",
    url: "https://jianlian.site",
    siteName: "建联",
    locale: "zh_CN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "建联 · 未来模拟器",
    description: "把未来问题变成可复盘预测。看路径、概率、依据、反证信号和复盘时间。",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} ${displaySans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
