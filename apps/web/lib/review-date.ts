const DAY = 86400000;

export function suggestedReviewAt(question: string, horizon = "", now = Date.now()): number {
  const text = `${question} ${horizon}`;
  const days = /明天|本周|下周|几天|\b(days?|weeks?|tomorrow)\b/i.test(text) ? 7
    : /本月|下月|个月|\bmonths?\b/i.test(text) ? 30
    : /股票|财报|市场|股价|\b(stock|earnings|market)\b/i.test(text) ? 30
    : /中考|高考|教育|政策|招生|\b(policy|school|exam)\b/i.test(text) ? 90
    : /年|长期|\b(year|long.term)\b/i.test(text) ? 180 : 90;
  return now + days * DAY;
}

export function dateInputValue(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseReviewDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T09:00:00`);
  return Number.isFinite(date.getTime()) && dateInputValue(date.getTime()) === value ? date.getTime() : null;
}
