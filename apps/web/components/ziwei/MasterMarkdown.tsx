"use client";

import React, { useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { normalizeChineseMarkdown } from "@/lib/ziwei/markdown-format";
import { GlassCard, type GlassOptics } from "@/components/liquid-glass";

type Props = {
  content: string;
  isInk: boolean;
};

/**
 * 专为手机与桌面中文深度阅读打磨的「建联大师」排版渲染器：
 * - 延续建联青玉（#147D83）与冰雾玄墨美学，取代粗糙默认 Tailwind prose；
 * - 15.5px / 1.82 舒适行高 + 左侧青玉细线章节标题 + 冰雾结论卡 + 紧凑无浪费缩进列表；
 * - 预处理中文全角标点旁的 `**加粗**`，保证 100% 零原始星号外泄。
 */
export function MasterMarkdown({ content, isInk }: Props) {
  const normalized = useMemo(() => normalizeChineseMarkdown(content), [content]);

  const verdictGlassOptics = useMemo<GlassOptics>(
    () => ({
      bendMode: "bezel",
      bendDepth: 0.34,
      refraction: 1.25,
      dispersion: 0.25,
      rimShine: 0.78,
      saturation: 1.55,
      borderColor: isInk ? "#56C2C7" : "#147D83",
      borderAlpha: isInk ? 0.28 : 0.16,
      borderWidth: 0.85,
      dark: {
        tintColor: "#11212A",
        tint: 0.44,
        borderColor: "#56C2C7",
        borderAlpha: 0.28,
      },
    }),
    [isInk],
  );

  const components = useMemo<Components>(
    () => ({
      p: ({ children }) => (
        <p className="mt-3 first:mt-0 mb-0 text-[15.5px] sm:text-[16px] leading-[1.82] tracking-[0.012em] break-words">
          {children}
        </p>
      ),
      h1: ({ children }) => (
        <h2
          className={`mt-6 first:mt-0 mb-2 font-display text-[16.5px] sm:text-[17.5px] font-semibold leading-snug tracking-tight border-l-[3px] pl-2.5 ${
            isInk ? "border-[#56C2C7] text-[#F1F5F9]" : "border-[#147D83] text-[#14202C]"
          }`}
        >
          {children}
        </h2>
      ),
      h2: ({ children }) => (
        <h3
          className={`mt-6 first:mt-0 mb-2 font-display text-[16px] sm:text-[17px] font-semibold leading-snug tracking-tight border-l-[3px] pl-2.5 ${
            isInk ? "border-[#56C2C7] text-[#F1F5F9]" : "border-[#147D83] text-[#14202C]"
          }`}
        >
          {children}
        </h3>
      ),
      h3: ({ children }) => (
        <h4
          className={`mt-5 first:mt-0 mb-2 font-display text-[15.5px] sm:text-[16px] font-semibold leading-snug tracking-tight border-l-2 pl-2.5 ${
            isInk ? "border-[#56C2C7]/85 text-[#E8F1F5]" : "border-[#147D83]/85 text-[#182532]"
          }`}
        >
          {children}
        </h4>
      ),
      h4: ({ children }) => (
        <h5
          className={`mt-3.5 mb-1 text-[15px] font-semibold leading-snug ${
            isInk ? "text-[#6AD1D6]" : "text-[#0F696E]"
          }`}
        >
          {children}
        </h5>
      ),
      strong: ({ children }) => (
        <strong className={`font-semibold ${isInk ? "text-[#F8FAFC]" : "text-[#0F172A]"}`}>
          {children}
        </strong>
      ),
      em: ({ children }) => (
        <em className={`not-italic ${isInk ? "text-[#6AD1D6]" : "text-[#147D83]"}`}>{children}</em>
      ),
      ul: ({ children }) => (
        <ul
          className={`my-2 space-y-2 pl-[18px] list-disc ${
            isInk ? "marker:text-[#56C2C7]/80" : "marker:text-[#147D83]/75"
          }`}
        >
          {children}
        </ul>
      ),
      ol: ({ children }) => (
        <ol
          className={`my-2 space-y-2 pl-[20px] list-decimal marker:font-mono marker:text-[13px] ${
            isInk ? "marker:text-[#56C2C7]/80" : "marker:text-[#64748B]"
          }`}
        >
          {children}
        </ol>
      ),
      li: ({ children }) => (
        <li className="text-[15.5px] sm:text-[16px] leading-[1.8] tracking-[0.012em] break-words [&>p]:my-0">
          {children}
        </li>
      ),
      blockquote: ({ children }) => (
        <GlassCard
          blur={3}
          tint={isInk ? 0.44 : 0.58}
          optics={verdictGlassOptics}
          className="my-3.5 rounded-[20px] px-4 py-3 text-[15px] leading-[1.78]"
        >
          <blockquote className="flex items-stretch gap-3">
            <span
              aria-hidden="true"
              className={`w-[3px] shrink-0 rounded-full ${
                isInk ? "bg-[#56C2C7]" : "bg-[#147D83]"
              }`}
            />
            <div className={isInk ? "text-[#EDF5F7]" : "text-[#15242E]"}>{children}</div>
          </blockquote>
        </GlassCard>
      ),
      hr: () => (
        <hr className={`my-4 border-0 border-t ${isInk ? "border-white/10" : "border-[#E3EAF2]"}`} />
      ),
      table: ({ children }) => (
        <div
          className={`my-2.5 w-full overflow-x-auto rounded-xl border ${
            isInk ? "border-white/10 bg-[#131B22]" : "border-[#DCE4EE] bg-white"
          }`}
        >
          <table className="w-full border-collapse text-left text-[13.5px] leading-relaxed">
            {children}
          </table>
        </div>
      ),
      th: ({ children }) => (
        <th
          className={`border-b px-3 py-2 font-display font-semibold whitespace-nowrap ${
            isInk
              ? "border-white/10 bg-white/[0.03] text-[#6AD1D6]"
              : "border-[#E2E8F0] bg-[#F4F8FB] text-[#1E293B]"
          }`}
        >
          {children}
        </th>
      ),
      td: ({ children }) => (
        <td
          className={`border-b px-3 py-2 align-top ${
            isInk ? "border-white/[0.06]" : "border-[#EDF2F7]"
          }`}
        >
          {children}
        </td>
      ),
      code: ({ children }) => (
        <code
          className={`rounded px-1.5 py-0.5 text-[13.5px] font-mono ${
            isInk ? "bg-white/10 text-[#6AD1D6]" : "bg-[#ECF3F5] text-[#0E6469]"
          }`}
        >
          {children}
        </code>
      ),
    }),
    [isInk, verdictGlassOptics],
  );

  return (
    <div
      className={`min-w-0 max-w-full [&>h2+p]:mt-0 [&>h3+p]:mt-0 [&>h4+p]:mt-0 ${
        isInk ? "text-[#D7E1EA]" : "text-[#253240]"
      }`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
