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
