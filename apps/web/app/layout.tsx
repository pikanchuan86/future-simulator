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
  themeColor: "#faf9f6",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://jianlian.site"),
  title: {
    default: "紫微天机",
    template: "%s · 紫微天机",
  },
  description:
    "紫微天机：把命盘变成可验证的人生推演。离线精准排盘、真太阳时与飞星四化，对话式 AI 深度断事、按需交互活盘与应验复盘。",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "紫微天机 · 对话式紫微斗数推演",
    description: "把命盘变成可验证的人生推演。离线精准排盘、真太阳时与飞星四化，对话式深度断事与应验复盘。",
    url: "https://jianlian.site",
    siteName: "紫微天机",
    locale: "zh_CN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "紫微天机 · 对话式紫微斗数推演",
    description: "把命盘变成可验证的人生推演。离线精准排盘、真太阳时与飞星四化，对话式深度断事与应验复盘。",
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
