export type Lang = "zh" | "en";
export type Verdict = "pending" | "hit" | "partial" | "miss";

export const UI: Record<
  Lang,
  { brand: string; placeholder: string; examples: string[]; backTitle: string }
> = {
  zh: {
    brand: "建联",
    placeholder: "问一个未来问题…",
    examples: ["AI 会怎样改变程序员", "未来中考会怎么变", "Nvidia 三年后怎么看"],
    backTitle: "返回首页 / 新对话",
  },
  en: {
    brand: "Jianlian",
    placeholder: "Ask a future question…",
    examples: ["How will AI change programmers?", "How will entrance exams change?", "Nvidia in three years"],
    backTitle: "Back / New chat",
  },
};

export const fmtDate = (ms: number, lang: Lang = "zh") =>
  new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : "zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit",
  });

export const footerDisclaimer = (kind: "future" | "normal", lang: Lang): string =>
  kind === "future"
    ? lang === "en"
      ? "AI projections are probabilistic and may be wrong. Not financial, legal, medical, or decision advice."
      : "AI 推演可能出错,仅供参考;不构成投资、法律、医疗或任何决策建议。"
    : lang === "en"
      ? "AI can make mistakes. Verify important information."
      : "AI 可能出错,重要信息请自行核实。";

export const publicErrorText = (kind: "future" | "normal", lang: Lang): string =>
  kind === "future"
    ? lang === "en" ? "The simulator is busy right now. Please retry in a moment." : "推演引擎现在有点忙,请稍后重试。"
    : lang === "en" ? "The service is busy right now. Please retry in a moment." : "服务现在有点忙,请稍后重试。";

export function buildShareText(
  h: {
    headline?: string; credibility?: string; horizon?: string;
    paths?: { name: string; prob?: string; summary?: string }[];
    sources?: { title?: string; url?: string }[];
  },
  lang: Lang,
): string {
  const en = lang === "en";
  let text = h.headline ? `${h.headline}\n` : "";
  const meta = [
    h.credibility ? `${en ? "Credibility" : "可信度"}:${h.credibility}` : "",
    h.horizon ? `${en ? "Horizon" : "时间尺度"}:${h.horizon}` : "",
  ].filter(Boolean);
  if (meta.length) text += `${meta.join(" | ")}\n`;
  for (const p of h.paths ?? []) {
    text += `\n• [${en ? "Prob." : "可能"}${p.prob ?? "-"}] ${p.name}:${p.summary ?? ""}`;
  }
  const sources = (h.sources ?? [])
    .filter((s) => s.title || s.url)
    .slice(0, 3)
    .map((s, i) => `${en ? "Source" : "来源"}${i + 1}:${s.title || s.url}${s.url ? ` ${s.url}` : ""}`);
  if (sources.length) text += `\n\n${sources.join("\n")}`;
  return (
    text.trim() +
    `\n\n${en ? "Generated at" : "生成时间"}:${new Date().toLocaleString(en ? "en-US" : "zh-CN")}` +
    (en
      ? "\nAI projections are for reference only and are not financial, legal, medical, or decision advice.\n\n— Jianlian · Future Simulator"
      : "\nAI 推演仅供参考,不构成投资、法律、医疗或任何决策建议。\n\n— 建联 · 未来模拟器")
  );
}
