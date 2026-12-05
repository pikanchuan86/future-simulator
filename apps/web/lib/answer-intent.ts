import { questionKind, type QuestionKind } from "./question";
import { parseAnswer } from "./parse-answer";

// Hidden content markers retain the server decision in the existing cloud message schema.
const MARKER = /^<!-- jianlian-intent:(normal|future) -->\r?\n/;
export function unpackAnswer(content: string): { content: string; intent?: QuestionKind } {
  const match = content.match(MARKER);
  return match ? { content: content.slice(match[0].length), intent: match[1] as QuestionKind } : { content };
}
export function packAnswer(content: string, intent: QuestionKind): string {
  return `<!-- jianlian-intent:${intent} -->\n${unpackAnswer(content).content}`;
}
export function answerIntent(content: string, question: string, intent?: QuestionKind): QuestionKind {
  if (intent) return intent;
  const stored = unpackAnswer(content);
  if (stored.intent) return stored.intent;
  return parseAnswer(stored.content).header ? "future" : questionKind(question);
}
