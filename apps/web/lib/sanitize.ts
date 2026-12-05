// 过滤模型偶尔泄漏的内部路由/分类词。只匹配明确的内部术语,避免误删正常英文正文。
const INTERNAL_LINE =
  /^(?:.*?(?:A模式|B模式|C模式|A\s*[.、]\s*未来|B\s*[.、]\s*命盘|C\s*[.、]\s*普通|[ABC]\s*类问题|属于\s*[ABC]\s*类|未来推演类|个人运势类|普通问答类|推演模式|命盘模式|普通模式|内部分类|系统指令|system instruction|developer instruction|future JSON 结论块|直接回答即可|蠢问题|傻问题|stupid question).*)$|^(?:这是|这属于).*(?:未来推演|普通问答|命盘).*(?:问题|类)/i;

export function sanitizeAssistantText(text: string): string {
  return text
    .split("\n")
    .filter((line) => !INTERNAL_LINE.test(line.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimStart();
}
