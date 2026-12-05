export type Lang = "zh" | "en";

export type Verdict = "pending" | "hit" | "partial" | "miss";

export const UI: Record<
  Lang,
  {
    brand: string;
    tagline: string;
    heroTitle: string;
    heroSub: string;
    placeholder: string;
    examples: string[];
    memory: string;
    disclaimer: string;
    backTitle: string;
    verdicts: { key: Verdict; label: string }[];
    thinking: { active: string; done: string; detailActive: string; detailDone: string };
    status: {
      searchingFuture: string;
      searching: string;
      answering: string;
      processing: string;
      generating: string;
    };
    errors: {
      prefix: string;
      busyFuture: string;
      busy: string;
      timeout: string;
      network: string;
      interrupted: string;
      retrying: string;
    };
    copy: { copy: string; copied: string };
    result: { credibility: string; horizon: string; source: string; prob: string; fullAnalysis: string };
    auth: Record<string, string>;
    history: Record<string, string>;
    footer: { anonymous: string; signedIn: string; privacy: string };
    a11y: Record<string, string>;
  }
> = {
  zh: {
    brand: "建联",
    tagline: "未来模拟器 · 与未来建联",
    heroTitle: "把未来问题变成可复盘预测",
    heroSub: "路径、依据、反证、复盘时间。",
    placeholder: "问一个未来问题…",
    examples: [
      "AI 会怎样改变程序员",
      "未来中考会怎么变",
      "Nvidia 三年后怎么看",
    ],
    memory: "建联记录",
    disclaimer: "推演基于历史类比,仅供参考,不构成投资或决策建议",
    backTitle: "返回首页 / 新对话",
    verdicts: [
      { key: "pending", label: "待定" },
      { key: "hit", label: "命中" },
      { key: "partial", label: "部分" },
      { key: "miss", label: "落空" },
    ],
    thinking: {
      active: "正在推演…",
      done: "思考过程",
      detailActive: "正在整理关键变量、可能路径和风险信号…",
      detailDone: "过程明细已隐藏,避免展示模型内部推理或服务端调度信息。",
    },
    status: {
      searchingFuture: "🔍 正在查现状…",
      searching: "🔍 正在查资料…",
      answering: "正在回答…",
      processing: "正在处理…",
      generating: "正在生成结论…",
    },
    errors: {
      prefix: "错误",
      busyFuture: "推演引擎现在有点忙,请稍后重试。",
      busy: "服务现在有点忙,请稍后重试。",
      timeout: "响应超时,请点重试。",
      network: "网络没连上,点重试一般就好。",
      interrupted: "回答被中断,请重试。",
      retrying: "网络波动,正在自动重试…",
    },
    copy: { copy: "复制结论", copied: "已复制 ✓" },
    result: {
      credibility: "可信度",
      horizon: "时间尺度",
      source: "来源",
      prob: "可能",
      fullAnalysis: "完整推演",
    },
    auth: {
      title: "登录 / 注册",
      emailHint:
        "可以匿名使用。登录只用于云端保存对话历史。预测记录登录后可云同步。",
      codeHint: "验证码已发到",
      codeHintSuffix: ",填进来即可登录。",
      emailPlaceholder: "你的邮箱",
      emailInvalid: "请输入有效邮箱",
      sendCode: "发送验证码",
      sending: "发送中…",
      codePlaceholder: "6 位验证码",
      codeInvalid: "请输入 6 位验证码",
      verify: "验证并登录",
      verifying: "验证中…",
      codeError: "验证码错误或已过期,请重试",
      changeEmail: "← 换邮箱",
      resend: "重新发送",
      cancel: "取消",
    },
    history: {
      title: "历史和预测记录",
      chats: "对话",
      records: "预测记录",
      close: "关闭",
      noCloud: "暂未登录云端历史。匿名对话不会云同步,但会保存在当前浏览器。",
      noCloudHint:
        "登录后可跨设备同步对话。预测记录登录后也会云同步。",
      noConvs: "还没有历史会话",
      untitled: "未命名",
      deleteConv: "删除会话",
      stats: "条推演 · 已结算",
      hitRate: "命中率",
      noRecords:
        "还没有预测记录。每次推演会自动存档,之后回来标命中/落空,就能积累一份可被现实检验的预测记录。",
      projected: "推演",
      review: "建议",
      reviewSuffix: "复查",
      deleteRecord: "删除",
    },
    footer: {
      anonymous: "匿名使用:对话保存在当前浏览器,不会云同步。",
      signedIn: "已登录:云端同步已开启。",
      privacy: "隐私政策",
    },
    a11y: {
      backHome: "返回首页",
      voiceInput: "语音输入",
      stopVoice: "停止语音输入",
      send: "发送",
      stop: "停止生成",
      chooseModel: "选择模型",
      choosePersona: "用某位大咖的思维方式分析",
      cancelSignIn: "取消登录",
      retry: "重试",
      history: "历史 / 预测记录",
      signOut: "退出",
      signIn: "登录",
    },
  },
  en: {
    brand: "Jianlian",
    tagline: "Future Simulator · connect with the future",
    heroTitle: "Turn a future question into a reviewable prediction",
    heroSub: "Paths, evidence, falsifiers, review date.",
    placeholder: "Ask a future question…",
    examples: [
      "How will AI change programmers?",
      "How will entrance exams change?",
      "Nvidia in three years",
    ],
    memory: "Record",
    disclaimer:
      "Projections rest on historical analogy — for reference only, not investment or decision advice.",
    backTitle: "Back / New chat",
    verdicts: [
      { key: "pending", label: "Pending" },
      { key: "hit", label: "Hit" },
      { key: "partial", label: "Partial" },
      { key: "miss", label: "Miss" },
    ],
    thinking: {
      active: "Projecting…",
      done: "Reasoning",
      detailActive: "Mapping key variables, paths, and risk signals…",
      detailDone: "Internal reasoning is hidden to avoid exposing model internals.",
    },
    status: {
      searchingFuture: "🔍 Checking current state…",
      searching: "🔍 Searching…",
      answering: "Answering…",
      processing: "Processing…",
      generating: "Generating summary…",
    },
    errors: {
      prefix: "Error",
      busyFuture: "The simulator is busy right now. Please retry in a moment.",
      busy: "The service is busy right now. Please retry in a moment.",
      timeout: "Response timed out. Please retry.",
      network: "Network connection failed. Please retry.",
      interrupted: "Response was interrupted. Please retry.",
      retrying: "Network hiccup — retrying automatically…",
    },
    copy: { copy: "Copy", copied: "Copied" },
    result: {
      credibility: "Credibility",
      horizon: "Horizon",
      source: "Source",
      prob: "Prob.",
      fullAnalysis: "Full analysis",
    },
    auth: {
      title: "Sign in",
      emailHint:
        "Anonymous use is available. Sign in only if you want cloud sync for conversations and prediction records.",
      codeHint: "Code sent to",
      codeHintSuffix: ". Enter it to sign in.",
      emailPlaceholder: "you@example.com",
      emailInvalid: "Enter a valid email",
      sendCode: "Send code",
      sending: "Sending…",
      codePlaceholder: "6-digit code",
      codeInvalid: "Enter the 6-digit code",
      verify: "Verify & sign in",
      verifying: "Verifying…",
      codeError: "Invalid or expired code",
      changeEmail: "← Change email",
      resend: "Resend code",
      cancel: "Cancel",
    },
    history: {
      title: "History and predictions",
      chats: "Chats",
      records: "Predictions",
      close: "Close",
      noCloud:
        "No cloud history yet. Anonymous chats stay in this browser only.",
      noCloudHint:
        "Sign in to sync conversations and prediction records across devices.",
      noConvs: "No conversations yet",
      untitled: "Untitled",
      deleteConv: "Delete conversation",
      stats: "predictions ·",
      hitRate: "Hit rate",
      noRecords:
        "No prediction records yet. Future projections are saved so you can review them later.",
      projected: "projected",
      review: "review around",
      reviewSuffix: "",
      deleteRecord: "Delete",
    },
    footer: {
      anonymous: "Anonymous: chats saved in this browser only.",
      signedIn: "Signed in: cloud sync is on.",
      privacy: "Privacy",
    },
    a11y: {
      backHome: "Back home",
      voiceInput: "Voice input",
      stopVoice: "Stop voice input",
      send: "Send",
      stop: "Stop generating",
      chooseModel: "Choose model",
      choosePersona: "Analyze through an expert's mind",
      cancelSignIn: "Cancel sign in",
      retry: "Retry",
      history: "History & predictions",
      signOut: "Sign out",
      signIn: "Sign in",
    },
  },
};

export function fmtDate(ms: number, lang: Lang) {
  return new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function footerDisclaimer(
  kind: "future" | "normal",
  lang: Lang,
): string {
  if (kind === "future") {
    return lang === "en"
      ? "AI projections are probabilistic and may be wrong. Not financial, legal, medical, or decision advice."
      : "AI 推演可能出错,仅供参考;不构成投资、法律、医疗或任何决策建议。";
  }
  return lang === "en"
    ? "AI can make mistakes. Verify important information."
    : "AI 可能出错,重要信息请自行核实。";
}

export function normalizeStatus(
  text: string,
  kind: "future" | "normal",
  t: (typeof UI)[Lang],
) {
  const s = text.trim();
  if (!s || /已连接|建联处理中/.test(s)) return "";
  if (/查现状/.test(s)) return t.status.searchingFuture;
  if (/查资料|搜索|search|读取|web/i.test(s)) return t.status.searching;
  if (/回答/.test(s)) return t.status.answering;
  if (kind === "future") return t.status.searchingFuture;
  return t.status.answering;
}

export function publicErrorText(
  kind: "future" | "normal",
  lang: Lang,
): string {
  const t = UI[lang];
  return kind === "future" ? t.errors.busyFuture : t.errors.busy;
}

export function buildShareText(
  h: {
    headline?: string;
    credibility?: string;
    horizon?: string;
    paths?: { name: string; prob?: string; summary?: string }[];
    sources?: { title?: string; url?: string }[];
  },
  lang: Lang,
): string {
  const t = UI[lang];
  let text = h.headline ? h.headline + "\n" : "";
  const meta = [
    h.credibility ? `${t.result.credibility}:${h.credibility}` : "",
    h.horizon ? `${t.result.horizon}:${h.horizon}` : "",
  ].filter(Boolean);
  if (meta.length) text += meta.join(" | ") + "\n";
  (h.paths ?? []).forEach((p) => {
    text += `\n• [${t.result.prob} ${p.prob ?? "-"}] ${p.name}:${p.summary ?? ""}`;
  });
  const sources = (h.sources ?? [])
    .filter((s) => s.title || s.url)
    .slice(0, 3)
    .map(
      (s, i) =>
        `${t.result.source}${i + 1}:${s.title || s.url}${s.url ? ` ${s.url}` : ""}`,
    );
  if (sources.length) text += "\n\n" + sources.join("\n");
  return (
    text.trim() +
    `\n\n${lang === "en" ? "Generated at" : "生成时间"}:${new Date().toLocaleString(lang === "en" ? "en-US" : "zh-CN")}` +
    (lang === "en"
      ? "\nAI projections are for reference only and are not financial, legal, medical, or decision advice.\n\n— Jianlian · Future Simulator"
      : "\nAI 推演仅供参考,不构成投资、法律、医疗或任何决策建议。\n\n— 建联 · 未来模拟器")
  );
}

export function errorMarker(lang: Lang) {
  return `**[${UI[lang].errors.prefix}]** `;
}

export function isErrorContent(content: string, lang: Lang) {
  const prefix = UI[lang].errors.prefix;
  return (
    content.includes(`**[${prefix}]**`) ||
    content.includes("[错误]") ||
    content.includes("[推演出错]")
  );
}
