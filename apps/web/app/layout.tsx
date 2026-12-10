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
  metadataBase: new URL("https://dongfangshuo.vercel.app"),
  title: {
    default: "东方朔",
    template: "%s · 东方朔",
  },
  description:
    "东方朔：坐堂观盘、谈人论事。直接对话报上生辰，离线精准排盘，紫微八字双盘合参讲透现实取舍。",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "东方朔",
    description: "坐堂观盘、谈人论事。直接对话报上生辰，离线精准排盘，紫微八字双盘合参讲透现实取舍。",
    url: "https://dongfangshuo.vercel.app",
    siteName: "东方朔",
    locale: "zh_CN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "东方朔",
    description: "坐堂观盘、谈人论事。直接对话报上生辰，离线精准排盘，紫微八字双盘合参讲透现实取舍。",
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
