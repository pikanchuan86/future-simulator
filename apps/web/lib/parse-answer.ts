import { hasAssistantFailure } from "./answer-status";

export type PathItem = { name: string; prob?: string; summary?: string };
export type SourceItem = { title?: string; url?: string; published_at?: string; supports?: string };
export type StockCandidate = {
  symbol: string; name?: string; market?: string; sector?: string; price?: string;
  metrics?: Record<string, string>; reasons?: string[]; risks?: string[];
};
export type ResultHeader = {
  headline?: string; credibility?: string; credibility_reason?: string; horizon?: string;
  paths?: PathItem[]; followups?: string[]; sources?: SourceItem[];
  criteria?: string[]; data_as_of?: string; candidates?: StockCandidate[];
};

const textValue = (v: unknown): string | undefined =>
  typeof v === "string" ? v.trim() || undefined : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined;

const probabilityValue = (v: unknown): string | undefined =>
  typeof v === "number" && Number.isFinite(v)
    ? v >= 0 && v <= 1 ? `${Math.round(v * 100)}%` : String(v)
    : textValue(v);

const credibilityValue = (v: unknown): string | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) {
    const score = v >= 0 && v <= 1 ? v : v / 100;
    return score >= 0.75 ? "较高" : score >= 0.45 ? "中等" : "较低";
  }
  return textValue(v);
};

const stringList = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const items = v.map(textValue).filter((x): x is string => Boolean(x));
  return items.length ? items : undefined;
};

const asObj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function stockCandidates(value: unknown): StockCandidate[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.map((item): StockCandidate | null => {
    const o = asObj(item);
    const symbol = o ? textValue(o.symbol || o.ticker || o.code) : undefined;
    if (!o || !symbol) return null;
    const rawMetrics = asObj(o.metrics);
    const metrics = rawMetrics
      ? Object.fromEntries(Object.entries(rawMetrics).map(([k, v]) => [k, textValue(v)]).filter(([, v]) => Boolean(v)))
      : undefined;
    return {
      symbol, name: textValue(o.name), market: textValue(o.market), sector: textValue(o.sector), price: textValue(o.price),
      metrics: metrics && Object.keys(metrics).length ? (metrics as Record<string, string>) : undefined,
      reasons: stringList(o.reasons || o.why), risks: stringList(o.risks || o.counterpoints),
    };
  }).filter((x): x is StockCandidate => x !== null).slice(0, 20);
  return out.length ? out : undefined;
}

/** Normalize model-authored JSON before it reaches React rendering. */
export function normalizeResultHeader(value: unknown): ResultHeader | null {
  const input = asObj(value);
  if (!input) return null;
  const headline = textValue(input.headline);
  if (headline && hasAssistantFailure(headline)) return null;
  const candidates = stockCandidates(input.candidates || input.stocks);
  if (!headline && !candidates) return null;

  const paths = Array.isArray(input.paths)
    ? input.paths.map((item): PathItem | null => {
        const p = asObj(item);
        const name = p ? textValue(p.name) : undefined;
        return p && name ? { name, prob: probabilityValue(p.prob), summary: textValue(p.summary) } : null;
      }).filter((x): x is PathItem => x !== null)
    : undefined;

  const sources = Array.isArray(input.sources)
    ? input.sources.map((item): SourceItem | null => {
        const s = asObj(item);
        if (!s) return null;
        const normalized = { title: textValue(s.title), url: textValue(s.url), published_at: textValue(s.published_at), supports: textValue(s.supports) };
        return normalized.title || normalized.url ? normalized : null;
      }).filter((x): x is SourceItem => x !== null)
    : undefined;

  return {
    headline,
    credibility: credibilityValue(input.credibility),
    credibility_reason: textValue(input.credibility_reason),
    horizon: textValue(input.horizon),
    paths: paths?.length ? paths : undefined,
    followups: stringList(input.followups),
    sources: sources?.length ? sources : undefined,
    criteria: stringList(input.criteria || input.dimensions),
    data_as_of: textValue(input.data_as_of || input.dataAsOf),
    candidates,
  };
}

function parseHeader(raw: string): ResultHeader | null {
  try { return normalizeResultHeader(JSON.parse(raw.trim())); }
  catch { return null; }
}

function splitJsonObject(text: string, startIndex: number) {
  let depth = 0, inString = false, escaped = false;
  for (let i = startIndex; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}" && --depth === 0) {
      return { json: text.slice(startIndex, i + 1), body: text.slice(i + 1).replace(/^```/, "").trim(), incomplete: false as const };
    }
  }
  return { json: text.slice(startIndex), body: "", incomplete: true as const };
}

/** 从流式文本里解析结论块 ```future {...} ``` */
export function parseAnswer(content: string): { header: ResultHeader | null; body: string; awaiting: boolean } {
  for (const m of content.matchAll(/```\s*(?:future|json)?\s*([\s\S]*?)```/gi)) {
    const raw = m[1].trim();
    if (!raw.startsWith("{")) continue;
    const header = parseHeader(raw);
    if (header) return { header, body: content.slice((m.index ?? 0) + m[0].length).trim(), awaiting: false };
    return { header: null, body: "", awaiting: true };
  }

  const ts = content.trimStart();
  if (ts.startsWith("{")) {
    const rawJson = splitJsonObject(ts, 0);
    if (!rawJson.incomplete) {
      const header = parseHeader(rawJson.json);
      if (header) return { header, body: rawJson.body, awaiting: false };
    }
    if (/^\{\s*"?(headline|credibility|horizon|paths|followups|sources)/i.test(ts)) {
      return { header: null, body: "", awaiting: true };
    }
  }

  const firstBrace = content.indexOf("{");
  if (firstBrace > 0 && firstBrace <= 1600) {
    const loose = splitJsonObject(content, firstBrace);
    if (!loose.incomplete) {
      const header = parseHeader(loose.json);
      if (header) return { header, body: loose.body, awaiting: false };
    }
    if (/"?(headline|credibility|horizon|paths|followups|sources)"?\s*:/i.test(loose.json)) {
      return { header: null, body: "", awaiting: true };
    }
  }

  if (/^```\s*(?:future|json)\b/i.test(ts) || /^```\s*\{/i.test(ts)) {
    return { header: null, body: "", awaiting: true };
  }
  return { header: null, body: content, awaiting: false };
}

const SECTION_TITLE = /^(?:#{1,4}\s*)?(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:推演正文|完整推演|推演报告|正文|问题重述|边界|当前状态|状态锚点|关键驱动力|关键不确定性|历史类比|未来多路径|结构性迁移|可观察信号|失效条件|时间尺度)/;

export function fallbackFutureAnswer(content: string): { header: ResultHeader; body: string } | null {
  const cleaned = content.trim();
  if (!cleaned || hasAssistantFailure(cleaned)) return null;
  const lines = cleaned.split("\n").map((l) => l.trim()).filter(Boolean);
  const cleanLine = (line: string) =>
    line.replace(/^#{1,4}\s*/, "").replace(/^\*\*(.*?)\*\*$/, "$1").replace(/^[-*>]\s*/, "").trim();

  const headlineLine =
    lines.find((l) => /^(?:#{1,4}\s*)?(?:\*\*)?(?:一句话判断|核心判断|核心结论|核心教训|结论)[：:]/.test(l)) ??
    lines.find((l) => /^#{1,4}\s+/.test(l) && !SECTION_TITLE.test(l)) ??
    lines.find((l) => {
      const v = cleanLine(l);
      return v.length >= 18 && v.length <= 180 && !SECTION_TITLE.test(l) && !/^(?:来源|数据源|指标|时间|路径[A-D一二三四])[：:]?/.test(v) && !/^\|/.test(v);
    });
  if (!headlineLine) return null;
  const headline = cleanLine(headlineLine).replace(/^(?:一句话判断|核心判断|核心结论|核心教训|结论)[：:]\s*/, "").slice(0, 120);
  if (!headline) return null;

  const paths: PathItem[] = [];
  for (let i = 0; i < lines.length && paths.length < 4; i += 1) {
    const m = cleanLine(lines[i]).match(/^(?:路径\s*)?[A-D一二三四][：:、.\s-]+(.+?)(?:[（(](?:概率|可能)[：:]?\s*([^)）]+)[)）])?$/);
    if (!m) continue;
    const next = cleanLine(lines[i + 1] || "");
    paths.push({
      name: m[1].replace(/[（(](?:概率|可能)[^)）]*[)）]/, "").trim().slice(0, 60),
      prob: m[2]?.trim().slice(0, 30),
      summary: next && !/^路径\s*[A-D一二三四]/.test(next) && !SECTION_TITLE.test(next) ? next.slice(0, 180) : undefined,
    });
  }

  const sources: SourceItem[] = [];
  const seen = new Set<string>();
  for (const m of cleaned.matchAll(/\[([^\]]{2,180})\]\((https?:\/\/[^)\s]+)\)/g)) {
    if (seen.has(m[2])) continue;
    seen.add(m[2]);
    sources.push({ title: m[1], url: m[2] });
    if (sources.length >= 6) break;
  }

  return {
    header: {
      headline,
      credibility: sources.length >= 2 ? "中等" : "较低",
      credibility_reason: sources.length >= 2
        ? `已提取 ${sources.length} 条可点击来源，关键数字仍应逐条核对。`
        : "未获得足够的可点击来源，结论仅作待核实的情景判断。",
      paths: paths.length ? paths : undefined,
      sources: sources.length ? sources : undefined,
    },
    body: cleaned,
  };
}
