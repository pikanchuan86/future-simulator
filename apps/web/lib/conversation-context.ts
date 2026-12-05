import { questionKind, type QuestionKind } from "./question";

type Message = { role: string; content: string };
const FOLLOWUP = /^(?:那|那么|如果|这条|这个|另一|还有|哪些信号|多久|什么情况|什么证据|这个判断|what about\b|and what\b|what if\b|when would\b|what evidence\b)/i;

/** Keep the last substantive topic through elliptical followups, reset on a new task. */
export function resolveQuestion(messages: Message[]) {
  let anchor = "";
  let previous = "";
  let current = "";
  let context = "";
  let kind: QuestionKind = "normal";
  for (const message of messages) {
    if (message.role !== "user") continue;
    current = message.content.trim();
    kind = questionKind(current, anchor || previous);
    const followup = Boolean(anchor && kind === "future" && (
      FOLLOWUP.test(current) || questionKind(current) === "normal"
    ));
    context = followup ? anchor : previous;
    if (!followup) anchor = kind === "future" ? current : "";
    previous = current;
  }
  const inherited = Boolean(anchor && anchor !== current && kind === "future");
  return { current, previous: context, kind, query: inherited ? `${anchor}\n${current}` : current };
}
