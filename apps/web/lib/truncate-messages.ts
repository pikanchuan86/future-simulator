type ChatMessage = { role: "user" | "assistant"; content: string };

const MAX_MESSAGES = 20;
const MAX_CHARS_PER_MSG = 8000;
const MAX_TOTAL_CHARS = 48_000;

/** 截断对话历史,控制 token 成本 */
export function truncateMessages(messages: ChatMessage[]): ChatMessage[] {
  const latestUser = messages.findLastIndex(m => m.role === "user");
  if (latestUser >= 0 && messages[latestUser].content.length > MAX_CHARS_PER_MSG) {
    throw new RangeError(`Current question exceeds ${MAX_CHARS_PER_MSG} characters`);
  }
  const trimmed = messages.map((m, index) => ({
    role: m.role,
    content: index === latestUser ? m.content : m.content.slice(0, MAX_CHARS_PER_MSG),
  }));

  let total = trimmed.reduce((s, m) => s + m.content.length, 0);
  let start = 0;
  while (trimmed.length - start > MAX_MESSAGES || total > MAX_TOTAL_CHARS) {
    total -= trimmed[start]?.content.length ?? 0;
    start += 1;
  }
  return trimmed.slice(start);
}
