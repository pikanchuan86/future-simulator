import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveQuestion } from "../conversation-context";
import { modelHistory, questionLengthError } from "../chat-history";
import { truncateMessages } from "../truncate-messages";
import { routeIntent, routingState } from "../intent-router.server";

const user = (content: string) => ({ role: "user" as const, content });
test("latest question is never silently cut and validation retains complete input", () => {
  const q = "a".repeat(8000) + "不要删除末尾条件";
  assert.ok(questionLengthError(q));
  assert.throws(() => truncateMessages([user(q)]), RangeError);
  assert.equal(q.endsWith("不要删除末尾条件"), true);
  assert.equal(questionLengthError("a".repeat(8000)), "");
  assert.equal(modelHistory([user("a".repeat(10000)), user("保留最新问题")])[0].content.length, 8000);
});
test("failed and stopped assistant drafts never enter later model history", () => {
  assert.deepEqual(modelHistory([
    user("question"), { role: "assistant", content: "partial secret draft", error: "stopped" },
    { role: "assistant", content: "[错误] legacy failure" },
    { role: "assistant", content: "A complete answer" }, user("followup"),
  ]), [user("question"), { role: "assistant", content: "A complete answer" }, user("followup")]);
});
test("repeated elliptical forecasts retain a topic and explicit new topics reset it", async () => {
  const messages = ["中考会取消吗？", "那上海呢？", "那北京呢？"].map(user);
  assert.equal(resolveQuestion(messages).kind, "future");
  assert.equal(resolveQuestion(messages).query, "中考会取消吗？\n那北京呢？");
  assert.deepEqual(routingState(messages), { current: "那北京呢？", previous: "中考会取消吗？" });
  assert.equal((await routeIntent(messages, { env: {} })).kind, "future");
  assert.equal(resolveQuestion([...messages, user("你好"), user("那北京呢？")]).kind, "normal");
  assert.equal(resolveQuestion([...messages, user("未来三年AI会如何发展？"), user("那教育行业呢？")]).query, "未来三年AI会如何发展？\n那教育行业呢？");
  assert.equal(resolveQuestion([...messages, user("请总结刚才的预测")]).kind, "normal");
  assert.equal(resolveQuestion([user("Will AI change work?"), user("What about education?"), user("And what about medicine?")]).kind, "future");
});
test("a sensitive inherited topic is not forwarded to the router", () => {
  assert.equal(routingState([user("未来部署会怎样？token: fixture-secret"), user("那上海呢？"), user("那北京呢？")]), null);
});
