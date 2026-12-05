import { test } from "node:test";
import assert from "node:assert/strict";
import { questionKind } from "../question";
import { truncateMessages } from "../truncate-messages";
import { parseLocalChats, upsertLocalChat } from "../local-chats";
import { canonicalReportBody } from "../report-body";
import { dateInputValue, parseReviewDate, suggestedReviewAt } from "../review-date";

test("natural forecasts and followups are distinguished from text operations", () => {
  for (const q of ["中考会取消吗？", "2028年程序员还能找到工作吗？", "AI会让我失业吗？", "未来三年AI怎样发展？"])
    assert.equal(questionKind(q), "future", q);
  for (const q of ["Will you translate this sentence?", "请翻译：未来十年", "你好", "你会翻译吗？", "你会写代码吗？", "建联能帮我吗？", "Would you help me write a letter?"])
    assert.equal(questionKind(q), "normal", q);
  assert.equal(questionKind("那上海呢？", "中考会取消吗？"), "future");
  assert.equal(questionKind("那上海呢？", "你好"), "normal");
});

test("long conversation request is bounded without losing newest question", () => {
  const messages = Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? "assistant" as const : "user" as const, content: `turn-${i}` }));
  const request = truncateMessages(messages);
  assert.ok(request.length <= 30);
  assert.equal(request.at(-1)?.content, "turn-100");
});

test("local history roundtrips and updates in place without silently evicting older chats", () => {
  const chats = upsertLocalChat([], "local-1", [{ role: "user", content: "hello" }]);
  const updated = upsertLocalChat(chats, "local-1", [...chats[0].messages, { role: "assistant", content: "hi" }]);
  assert.equal(updated.length, 1);
  assert.equal(parseLocalChats(JSON.stringify(updated))[0].messages.length, 2);
  for (const bad of [null, "bad", "{}", '[{"id":"x"}]']) assert.deepEqual(parseLocalChats(bad), []);
});

test("canonical paths replace contradictory prose and remain idempotent", () => {
  const paths = [{ name: "基准路径", prob: "中", summary: "逐步变化" }];
  const body = "### 当前状态\n事实。\n\n### 2. 三条路径\n错误路径\n\n### 3. 观察信号\n信号。";
  const result = canonicalReportBody(body, paths);
  assert.ok(!result.includes("错误路径"));
  assert.ok(result.includes("基准路径"));
  assert.ok(result.includes("信号。"));
  assert.equal(canonicalReportBody(result, paths), result);
  assert.ok(canonicalReportBody("### 观察信号\n信号。", paths).indexOf("基准路径") < canonicalReportBody("### 观察信号\n信号。", paths).indexOf("观察信号"));
});

test("review dates follow topic and can roundtrip a chosen calendar date", () => {
  const now = new Date("2026-10-04T09:00:00").getTime();
  assert.equal(suggestedReviewAt("下周会怎样", "", now), now + 7 * 86400000);
  assert.equal(suggestedReviewAt("未来三年中考改革", "", now), now + 90 * 86400000);
  assert.equal(suggestedReviewAt("未来三年AI", "", now), now + 180 * 86400000);
  assert.equal(dateInputValue(parseReviewDate("2026-11-15")!), "2026-11-15");
  assert.equal(parseReviewDate("2026-02-30"), null);
  assert.equal(parseReviewDate(""), null);
});
