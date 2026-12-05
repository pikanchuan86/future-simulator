// One anchored repetition: no overlapping whitespace quantifiers or multiline retries.
const FAILURE_PREFIX = /^[\s#*]*\[(?:错误|推演出错|error)\]/i;

function hasFailureInParagraph(lines: string[]): boolean {
  const candidates: number[] = [];
  let offset = 0;
  for (const line of lines) {
    if (FAILURE_PREFIX.test(line)) candidates.push(offset);
    offset += line.length + 1;
  }
  if (!candidates.length) return false;

  const text = lines.join("\n");
  const ticks = [...text.matchAll(/`+/g)];
  const closing = new Array<number>(ticks.length).fill(-1);
  const nextByLength = new Map<number, number>();
  // Index matching delimiters once, rather than rescanning for every unmatched opener.
  for (let i = ticks.length - 1; i >= 0; i--) {
    const run = ticks[i];
    let slashes = 0;
    for (let j = run.index - 1; j >= 0 && text[j] === "\\"; j--) slashes++;
    const openingLength = run[0].length - (slashes % 2);
    closing[i] = nextByLength.get(openingLength) ?? -1;
    nextByLength.set(run[0].length, i);
  }

  let candidate = 0;
  for (let i = 0; i < ticks.length; i++) {
    const end = closing[i];
    if (end < 0) continue;
    if (candidates[candidate] < ticks[i].index) return true;
    while (candidate < candidates.length && candidates[candidate] < ticks[end].index) candidate++;
    if (candidate === candidates.length) return false;
    i = end;
  }
  return candidate < candidates.length;
}

function hasLegacyHeaderFailure(raw: string): boolean {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const headline = (value as { headline?: unknown }).headline;
    return typeof headline === "string" && FAILURE_PREFIX.test(headline);
  } catch {
    return false;
  }
}

function jsonObjectEnd(text: string): number | null {
  if (!text.startsWith("{")) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i + 1;
  }
  return null;
}

/** Recognize legacy failures outside Markdown examples, including an actual leading header. */
export function hasAssistantFailure(content: string): boolean {
  let atStart = true;
  const leading = content.trimStart();
  const whitespace = content.slice(0, content.length - leading.length);
  const indent = whitespace.slice(Math.max(whitespace.lastIndexOf("\n"), whitespace.lastIndexOf("\r")) + 1);
  const jsonEnd = /^(?: {4}| {0,3}\t)/.test(indent) ? null : jsonObjectEnd(leading);
  if (jsonEnd !== null) {
    if (hasLegacyHeaderFailure(leading.slice(0, jsonEnd))) return true;
    content = leading.slice(jsonEnd);
    atStart = false;
  }

  let fence: { marker: string; length: number; headerLines?: string[] } | null = null;
  let quoted = false;
  let paragraph: string[] = [];
  const flushParagraph = () => {
    const failed = hasFailureInParagraph(paragraph);
    paragraph = [];
    return failed;
  };

  for (const line of content.split(/\r\n?|\n/)) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    const info = delimiter ? line.slice(delimiter[0].length).trim() : "";
    if (fence) {
      if (delimiter && delimiter[1][0] === fence.marker &&
          delimiter[1].length >= fence.length && !info) {
        if (fence.headerLines && hasLegacyHeaderFailure(fence.headerLines.join("\n"))) return true;
        fence = null;
      } else {
        fence.headerLines?.push(line);
      }
      continue;
    }

    if (!line.trim()) {
      if (flushParagraph()) return true;
      quoted = false;
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      if (flushParagraph()) return true;
      quoted = true;
      atStart = false;
      continue;
    }

    const opensFence = delimiter && (delimiter[1][0] === "~" || !info.includes("`"));
    const startsBlock = opensFence || /^ {0,3}(?:#{1,6}(?:\s|$)|(?:[-+*]|\d{1,9}[.)])\s)/.test(line);
    // Unprefixed continuation lines still belong to the quoted paragraph until a block boundary.
    if (quoted && !startsBlock) continue;
    quoted = false;

    if (/^(?: {4}| {0,3}\t)/.test(line)) {
      if (flushParagraph()) return true;
      atStart = false;
      continue;
    }
    if (startsBlock && flushParagraph()) return true;
    if (opensFence && delimiter) {
      fence = {
        marker: delimiter[1][0],
        length: delimiter[1].length,
        // After prose begins, even a future/json fence is an example, not answer metadata.
        headerLines: atStart && ["", "future", "json"].includes(info.toLowerCase()) ? [] : undefined,
      };
      atStart = false;
      continue;
    }
    atStart = false;
    paragraph.push(line);
  }
  if (fence?.headerLines && hasLegacyHeaderFailure(fence.headerLines.join("\n"))) return true;
  return flushParagraph();
}

export function isReviewablePrediction(record: { headline?: string; body?: string }): boolean {
  return Boolean(record.headline?.trim()) &&
    !hasAssistantFailure(record.headline || "") && !hasAssistantFailure(record.body || "");
}
