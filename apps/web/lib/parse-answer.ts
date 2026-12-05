import { hasAssistantFailure } from "./answer-status";

export type PathItem = { name: string; prob?: string; summary?: string };
export type SourceItem = {
  title?: string;
  url?: string;
  published_at?: string;
  supports?: string;
};
export type StockCandidate = {
  symbol: string;
  name?: string;
  market?: string;
  sector?: string;
  price?: string;
  metrics?: Record<string, string>;
  reasons?: string[];
  risks?: string[];
};
export type ResultHeader = {
  headline?: string;
  credibility?: string;
  credibility_reason?: string;
  horizon?: string;
  paths?: PathItem[];
  followups?: string[];
  sources?: SourceItem[];
  criteria?: string[];
  data_as_of?: string;
  candidates?: StockCandidate[];
};

function textValue(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function probabilityValue(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value >= 0 && value <= 1 ? `${Math.round(value * 100)}%` : String(value);
  }
  return textValue(value);
}

function credibilityValue(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const score = value >= 0 && value <= 1 ? value : value / 100;
    if (score >= 0.75) return "较高";
    if (score >= 0.45) return "中等";
    return "较低";
  }
  return textValue(value);
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.map(textValue).filter((item): item is string => Boolean(item));
  return items.length ? items : undefined;
}

function stockCandidates(value: unknown): StockCandidate[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const candidates = value
    .map((item): StockCandidate | null => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const input = item as Record<string, unknown>;
      const symbol = textValue(input.symbol || input.ticker || input.code);
      if (!symbol) return null;
      const metrics =
        input.metrics && typeof input.metrics === "object" && !Array.isArray(input.metrics)
          ? Object.fromEntries(
              Object.entries(input.metrics as Record<string, unknown>)
                .map(([key, item]) => [key, textValue(item)])
                .filter(([, item]) => Boolean(item)),
            )
          : undefined;
      return {
        symbol,
        name: textValue(input.name),
        market: textValue(input.market),
        sector: textValue(input.sector),
        price: textValue(input.price),
        metrics: metrics && Object.keys(metrics).length ? metrics : undefined,
        reasons: stringList(input.reasons || input.why),
        risks: stringList(input.risks || input.counterpoints),
      };
    })
    .filter((item): item is StockCandidate => item !== null)
    .slice(0, 20);
  return candidates.length ? candidates : undefined;
}

/** Normalize model-authored JSON before it reaches React rendering. */
export function normalizeResultHeader(value: unknown): ResultHeader | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const headline = textValue(input.headline);
  if (headline && hasAssistantFailure(headline)) return null;
  const candidates = stockCandidates(input.candidates || input.stocks);
  if (!headline && !candidates) return null;

  const paths = Array.isArray(input.paths)
    ? input.paths
        .map((item): PathItem | null => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return null;
          const path = item as Record<string, unknown>;
          const name = textValue(path.name);
          if (!name) return null;
          return {
            name,
            prob: probabilityValue(path.prob),
            summary: textValue(path.summary),
          };
        })
        .filter((item): item is PathItem => item !== null)
    : undefined;
  const followups = Array.isArray(input.followups)
    ? input.followups.map(textValue).filter((item): item is string => Boolean(item))
    : undefined;
  const sources = Array.isArray(input.sources)
    ? input.sources
        .map((item): SourceItem | null => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return null;
          const source = item as Record<string, unknown>;
          const normalized = {
            title: textValue(source.title),
            url: textValue(source.url),
            published_at: textValue(source.published_at),
            supports: textValue(source.supports),
          };
          return normalized.title || normalized.url ? normalized : null;
        })
        .filter((item): item is SourceItem => item !== null)
    : undefined;

  return {
    headline,
    credibility: credibilityValue(input.credibility),
    credibility_reason: textValue(input.credibility_reason),
    horizon: textValue(input.horizon),
    paths: paths?.length ? paths : undefined,
    followups: followups?.length ? followups : undefined,
    sources: sources?.length ? sources : undefined,
    criteria: stringList(input.criteria || input.dimensions),
    data_as_of: textValue(input.data_as_of || input.dataAsOf),
    candidates,
  };
}

function parseHeader(raw: string): ResultHeader | null {
  try {
    return normalizeResultHeader(JSON.parse(raw.trim()));
  } catch {
    /* still streaming or malformed */
  }
  return null;
}

function splitJsonObjectAtStart(text: string) {
  if (!text.trimStart().startsWith("{")) return null;
  const leading = text.length - text.trimStart().length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = leading; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return {
          json: text.slice(leading, i + 1),
          body: text.slice(i + 1).trim(),
        };
      }
    }
  }
  return { json: text.slice(leading), body: "", incomplete: true as const };
}

/** 从流式文本里解析结论块 ```future {...} ``` */
export function parseAnswer(content: string): {
  header: ResultHeader | null;
  body: string;
  awaiting: boolean;
} {
  const fences = content.matchAll(/```\s*(?:future|json)?\s*([\s\S]*?)```/gi);
  for (const m of fences) {
    const raw = m[1].trim();
    if (!raw.startsWith("{")) continue;
    const header = parseHeader(raw);
    if (header) {
      const body = content.slice((m.index ?? 0) + m[0].length).trim();
      return { header, body, awaiting: false };
    }
    return { header: null, body: "", awaiting: true };
  }

  const ts = content.trimStart();
  const rawJson = splitJsonObjectAtStart(ts);
  if (rawJson) {
    if (!rawJson.incomplete) {
      const header = parseHeader(rawJson.json);
      if (header) return { header, body: rawJson.body, awaiting: false };
    }
    if (/^\{\s*"?(headline|credibility|horizon|paths|followups|sources)/i.test(ts)) {
      return { header: null, body: "", awaiting: true };
    }
  }

  if (/^```\s*(?:future|json)\b/i.test(ts) || /^```\s*\{/i.test(ts)) {
    return { header: null, body: "", awaiting: true };
  }
  return { header: null, body: content, awaiting: false };
}

export function fallbackFutureAnswer(content: string): {
  header: ResultHeader;
  body: string;
} | null {
  const cleaned = content.trim();
  if (!cleaned || hasAssistantFailure(cleaned)) return null;
  const lines = cleaned
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const sectionTitle = /^(?:#{1,4}\s*)?(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:推演正文|完整推演|推演报告|正文|问题重述|边界|当前状态|状态锚点|关键驱动力|关键不确定性|历史类比|未来多路径|结构性迁移|可观察信号|失效条件|时间尺度)/;
  const cleanLine = (line: string) =>
    line
      .replace(/^#{1,4}\s*/, "")
      .replace(/^\*\*(.*?)\*\*$/, "$1")
      .replace(/^[-*>]\s*/, "")
      .trim();
  const headlineLine =
    lines.find((line) =>
      /^(?:#{1,4}\s*)?(?:\*\*)?(?:一句话判断|核心判断|核心结论|核心教训|结论)[：:]/.test(line),
    ) ??
    lines.find((line) => /^#{1,4}\s+/.test(line) && !sectionTitle.test(line)) ??
    lines.find((line) => {
      const value = cleanLine(line);
      return value.length >= 18 && value.length <= 180 && !sectionTitle.test(line) && !/^\|/.test(value);
    });
  if (!headlineLine) return null;
  const headline = cleanLine(headlineLine)
    .replace(/^(?:一句话判断|核心判断|核心结论|核心教训|结论)[：:]\s*/, "")
    .slice(0, 120);
  if (!headline) return null;
  return { header: { headline }, body: cleaned };
}
