import { hasAssistantFailure } from "./answer-status";
import { truncateMessages } from "./truncate-messages";

export const MAX_QUESTION_CHARS = 8000;
type Message = { role: "user" | "assistant"; content: string; error?: string };

export function questionLengthError(question: string, lang = "zh"): string {
  if (question.length <= MAX_QUESTION_CHARS) return "";
  return lang === "en"
    ? `Your question exceeds ${MAX_QUESTION_CHARS} characters. Shorten it before sending; your text has been kept.`
    : `问题超过 ${MAX_QUESTION_CHARS} 字符，请精简后再发送。输入内容已保留。`;
}

/** Incomplete answers remain visible in history, but never become model context. */
export function modelHistory(messages: Message[]) {
  return truncateMessages(messages.filter(m => m.role === "user" || (
    !m.error && Boolean(m.content.trim()) && !hasAssistantFailure(m.content)
  )));
}
