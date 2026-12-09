"use client";

import React, { useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { normalizeChineseMarkdown } from "@/lib/ziwei/markdown-format";

type Props = {
  content: string;
  isInk: boolean;
};

/**
 * 专为手机端中文阅读打磨的「紫微先生」排版渲染器：
 * - 不使用粗糙的默认 Tailwind prose（窄屏缩进大、标题突兀、易漏出 `**`）；
 * - 统一 15.5px 字号 + 1.82 行高 + 朱砂细线小节标题 + 紧贴左缘的无废白列表 + 引言结论卡；
 * - 自动修复中文全角标点旁的 `**加粗**` 解析边界，确保手机屏幕零原始星号。
 */
export function MasterMarkdown({ content, isInk }: Props) {
  const normalized = useMemo(() => normalizeChineseMarkdown(content), [content]);

  const components = useMemo<Components>(
    () => ({
      p: ({ children }) => (
        <p className="mt-3 first:mt-0 mb-0 text-[15.5px] sm:text-[16px] leading-[1.82] tracking-[0.012em] break-words">
          {children}
        </p>
      ),
      h1: ({ children }) => (
        <h2
          className={`mt-6 first:mt-0 mb-2 font-serif-cn text-[16.5px] sm:text-[17.5px] font-bold leading-snug tracking-wide border-l-[3px] pl-2.5 ${
            isInk ? "border-[#EBC87D] text-[#F5EFE2]" : "border-[#9E2A2B] text-[#1F1915]"
          }`}
        >
          {children}
        </h2>
      ),
      h2: ({ children }) => (
        <h3
          className={`mt-6 first:mt-0 mb-2 font-serif-cn text-[16px] sm:text-[17px] font-bold leading-snug tracking-wide border-l-[3px] pl-2.5 ${
            isInk ? "border-[#EBC87D] text-[#F5EFE2]" : "border-[#9E2A2B] text-[#1F1915]"
          }`}
        >
          {children}
        </h3>
      ),
      h3: ({ children }) => (
        <h4
          className={`mt-5 first:mt-0 mb-2 font-serif-cn text-[15.5px] sm:text-[16px] font-bold leading-snug tracking-wide border-l-2 pl-2.5 ${
            isInk ? "border-[#EBC87D]/85 text-[#F3EBD8]" : "border-[#9E2A2B]/85 text-[#241D18]"
          }`}
        >
          {children}
        </h4>
      ),
      h4: ({ children }) => (
        <h5
          className={`mt-3.5 mb-0.5 text-[15px] font-semibold leading-snug ${
            isInk ? "text-[#EBC87D]" : "text-[#8C2D2E]"
          }`}
        >
          {children}
        </h5>
      ),
      strong: ({ children }) => (
        <strong className={`font-semibold ${isInk ? "text-[#F8F3E6]" : "text-[#1A1410]"}`}>
          {children}
        </strong>
      ),
      em: ({ children }) => (
        <em className={`not-italic ${isInk ? "text-[#EBC87D]" : "text-[#8C2D2E]"}`}>{children}</em>
      ),
      ul: ({ children }) => (
        <ul
          className={`my-1.5 space-y-2 pl-[18px] list-disc ${
            isInk ? "marker:text-[#EBC87D]/70" : "marker:text-[#9E2A2B]/65"
          }`}
        >
          {children}
        </ul>
      ),
      ol: ({ children }) => (
        <ol
          className={`my-1.5 space-y-2 pl-[20px] list-decimal marker:font-serif-cn marker:text-[13.5px] ${
            isInk ? "marker:text-[#EBC87D]/75" : "marker:text-[#8C7B68]"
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
        <blockquote
          className={`my-3.5 rounded-xl border-l-[3px] px-3.5 py-2.5 text-[15px] leading-[1.78] ${
            isInk
              ? "border-[#EBC87D] bg-[#161B26] text-[#F1EAE0]"
              : "border-[#9E2A2B] bg-[#F4EFE5] text-[#2C241E]"
          }`}
        >
          <div>{children}</div>
        </blockquote>
      ),
      hr: () => (
        <hr className={`my-4 border-0 border-t ${isInk ? "border-white/10" : "border-[#E6DFD2]"}`} />
      ),
      table: ({ children }) => (
        <div
          className={`my-2 w-full overflow-x-auto rounded-xl border ${
            isInk ? "border-white/10 bg-[#141822]" : "border-[#E4DDD0] bg-white"
          }`}
        >
          <table className="w-full border-collapse text-left text-[13.5px] leading-relaxed">
            {children}
          </table>
        </div>
      ),
      th: ({ children }) => (
        <th
          className={`border-b px-3 py-2 font-serif-cn font-semibold whitespace-nowrap ${
            isInk
              ? "border-white/10 bg-white/[0.03] text-[#EBC87D]"
              : "border-[#EAE3D5] bg-[#F7F3EA] text-[#3B322A]"
          }`}
        >
          {children}
        </th>
      ),
      td: ({ children }) => (
        <td
          className={`border-b px-3 py-2 align-top ${
            isInk ? "border-white/[0.06]" : "border-[#EFEAE0]"
          }`}
        >
          {children}
        </td>
      ),
      code: ({ children }) => (
        <code
          className={`rounded px-1.5 py-0.5 text-[13.5px] font-mono ${
            isInk ? "bg-white/10 text-[#EBC87D]" : "bg-[#EFEAE0] text-[#7D2425]"
          }`}
        >
          {children}
        </code>
      ),
    }),
    [isInk],
  );

  return (
    <div
      className={`min-w-0 max-w-full [&>h2+p]:mt-0 [&>h3+p]:mt-0 [&>h4+p]:mt-0 ${
        isInk ? "text-[#DDD8CE]" : "text-[#2E2620]"
      }`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
