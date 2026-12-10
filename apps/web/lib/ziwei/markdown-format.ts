// 修复 CommonMark/micromark 在中文全角标点旁的 **加粗** 解析失效问题
// （例如 `正走在**34-43岁的大限（戊申运）**上`、`这是**“逢机主变”**的象`），
// 并规整段落空行节奏，避免手机端页面漏出原始 `**` 星号或出现断裂大片空白。

const CJK_OR_WORD = /[\u4e00-\u9fff\u3400-\u4dbfA-Za-z0-9]/;
const CJK_PUNCT = /[（）()「」『』【】《》“”‘’""''：:；;，,。.！？!?、—…]/;
// U+200A HAIR SPACE 属于 Unicode Zs 空白类，满足 CommonMark left/right-flanking 规则，视觉上几乎零宽
const HAIR_SPACE = "\u200A";

function fixCjkBoldLine(line: string): string {
  // 保护行内代码 `...`
  const parts = line.split(/(`[^`]*`)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;

      return part.replace(/\*\*([^\n*]+?)\*\*/g, (match, inner: string, offset: number, full: string) => {
        const trimmed = inner.trim();
        if (!trimmed) return match;

        const prevChar = offset > 0 ? full[offset - 1] : "";
        const nextChar = full[offset + match.length] ?? "";
        const startsWithPunct = CJK_PUNCT.test(trimmed[0]);
        const endsWithPunct = CJK_PUNCT.test(trimmed[trimmed.length - 1]);

        const needLeft = Boolean(prevChar && CJK_OR_WORD.test(prevChar) && startsWithPunct);
        const needRight = Boolean(nextChar && CJK_OR_WORD.test(nextChar) && endsWithPunct);

        return `${needLeft ? HAIR_SPACE : ""}**${trimmed}**${needRight ? HAIR_SPACE : ""}`;
      });
    })
    .join("");
}

export function normalizeChineseMarkdown(markdown: string): string {
  if (!markdown) return "";
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let inFence = false;

  const fixed = lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    return fixCjkBoldLine(line);
  });

  // 合并过多空行，保持紧凑清晰的手机阅读节奏
  return fixed.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const FOLLOWUP_TAG = "<<<FOLLOWUPS>>>";

/**
 * 流式安全拆分大师回复正文与末尾动态推荐追问（<<<FOLLOWUPS>>>）：
 * - 在流式传输中若末尾出现未传完的哨兵前缀（如 `<<<FOL`），自动暂藏避免界面闪烁标签；
 * - 拆分后返回纯净展示正文 `body` 与强关联本轮对话的 1-3 条追问 `followUps`。
 */
export function splitMasterFollowUps(rawText: string): {
  body: string;
  followUps: string[];
} {
  if (!rawText) return { body: "", followUps: [] };

  const idx = rawText.indexOf(FOLLOWUP_TAG);
  if (idx >= 0) {
    const body = rawText.slice(0, idx).trimEnd();
    const tail = rawText.slice(idx + FOLLOWUP_TAG.length).trim();
    const followUps: string[] = [];

    // 优先尝试 JSON 数组解析，其次按行解析（兼容模型输出 `- 问题` / `1. 问题` / 纯文本行，且不误删「2027年…」开头的年份）
    const stripListPrefix = (s: string) =>
      s
        .trim()
        .replace(/^(?:[-•*]\s+|\d+[.、)）]\s*)/, "")
        .replace(/^["'「『[]+|["'」』\],]+$/g, "")
        .trim();

    const jsonMatch = tail.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === "string") {
              const cleaned = stripListPrefix(item);
              if (cleaned.length >= 4 && cleaned.length <= 36 && !followUps.includes(cleaned)) {
                followUps.push(cleaned);
              }
            }
          }
        }
      } catch {
        // fall through to line parser
      }
    }

    if (followUps.length === 0) {
      for (const line of tail.split("\n")) {
        const cleaned = stripListPrefix(line);
        if (cleaned.length >= 4 && cleaned.length <= 36 && !followUps.includes(cleaned)) {
          followUps.push(cleaned);
        }
      }
    }

    return { body, followUps: followUps.slice(0, 3) };
  }

  // 流式传输过程中，防止末尾半截 `<<<FOL` 闪现到屏幕上
  const partialMatch = rawText.match(/\n?<{1,3}[A-Z]*>{0,3}$/);
  if (partialMatch) {
    const tailCandidate = partialMatch[0].replace(/^\n/, "");
    if (FOLLOWUP_TAG.startsWith(tailCandidate)) {
      return { body: rawText.slice(0, rawText.length - partialMatch[0].length).trimEnd(), followUps: [] };
    }
  }

  return { body: rawText, followUps: [] };
}
