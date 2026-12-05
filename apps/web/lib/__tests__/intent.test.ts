import { test } from "node:test";
import assert from "node:assert/strict";
import { routeIntent, routingState, validIntentAnswer } from "../intent-router.server";
import { answerIntent, packAnswer, unpackAnswer } from "../answer-intent";
import { questionKind } from "../question";
import { parseLocalChats, upsertLocalChat } from "../local-chats";

const env = { JEV_ENABLED: "true", TYPESAFE_API_KEY: "unit-test-key" };
const messages = [{ role: "user", content: "帮我翻译：未来十年，AI会改变工作。" }];
const answer = (choice = "normal", confidence = .98) => ({ type: "choice", choice, confidence, probabilities: { normal: choice === "normal" ? .98 : .02, future: choice === "future" ? .98 : .02 } });
const ok = (value: unknown) => (async () => Response.json({ answers: { intent: value } })) as typeof fetch;

test("Jev decides intent while sending only bounded user text", async () => {
  let payload;
  const result = await routeIntent([
    { role: "user", content: "中考会取消吗？" },
    { role: "assistant", content: "private answer" },
    { role: "user", content: "那上海呢？" },
  ], { env, fetch: (async (url, init) => {
    assert.equal(url, "https://api.typesafe.ai/v1/systemone");
    payload = JSON.parse(String(init?.body));
    return Response.json({ answers: { intent: answer("future") } });
  }) as typeof fetch });
  assert.equal(result.kind, "future");
  assert.equal(result.source, "jev");
  assert.deepEqual(JSON.parse(payload!.state), { previous: "中考会取消吗？", current: "那上海呢？" });
  assert.equal(payload!.model, "jev-1.13.0");
  assert.equal((await routeIntent(messages, { env, fetch: ok(answer()) })).kind, "normal");
});

test("existing rules handle outages, invalid responses and uncertain decisions", async () => {
  const cases: [typeof fetch, string][] = [
    [ok(answer("normal", .5)), "low_confidence"],
    [ok({ ...answer(), choice: "stocks" }), "invalid_response"],
    [ok({ ...answer(), probabilities: { future: .9, normal: .9 } }), "invalid_response"],
    [ok({ ...answer(), confidence: "high" }), "invalid_response"],
    [(async () => new Response("limited", { status: 429 })) as typeof fetch, "http_429"],
    [(async () => new Response("failed", { status: 503 })) as typeof fetch, "http_503"],
    [(async () => { throw new Error("offline"); }) as typeof fetch, "unavailable"],
  ];
  for (const [fetcher, reason] of cases) {
    const result = await routeIntent(messages, { env, fetch: fetcher });
    assert.equal(result.source, "rules");
    assert.equal(result.reason, reason);
    assert.equal(result.kind, questionKind(messages[0].content));
  }
  assert.equal(validIntentAnswer({ ...answer(), probabilities: { normal: .1, future: .9 } }), null);
});

test("routing deadline falls back but user cancellation propagates", async () => {
  const blocked: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    init!.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  });
  assert.equal((await routeIntent(messages, { env: { ...env, JEV_TIMEOUT_MS: "50" }, fetch: blocked })).reason, "timeout");
  const controller = new AbortController();
  const pending = routeIntent(messages, { env, fetch: blocked, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, { name: "AbortError" });
});

test("disabled, missing-key, oversized and credential inputs never call vendor", async () => {
  const noFetch: typeof fetch = async () => { throw new Error("must not call"); };
  assert.equal((await routeIntent(messages, { env: {}, fetch: noFetch })).reason, "disabled");
  assert.equal((await routeIntent(messages, { env: { JEV_ENABLED: "true" }, fetch: noFetch })).reason, "missing_key");
  for (const content of ["api_key: private", "Bearer secret-token", "ghp_abcdefghijklmnopqrstuv"]) {
    assert.equal((await routeIntent([{ role: "user", content }], { env, fetch: noFetch })).reason, "sensitive_input");
  }
  assert.equal((await routeIntent([{ role: "user", content: "a".repeat(2001) }], { env, fetch: noFetch })).reason, "input_bound");
  assert.deepEqual(routingState([{ role: "user", content: "发给 a@example.com，电话 13812345678" }]), { current: "发给 [email]，电话 [phone]", previous: "" });
});

test("server intent survives local history and cloud content round trips", () => {
  const text = "未来三年，AI 会改变工作。";
  const saved = packAnswer(text, "normal");
  assert.equal(packAnswer(saved, "normal"), saved);
  assert.deepEqual(unpackAnswer(saved), { content: text, intent: "normal" });
  assert.equal(answerIntent(saved, "预测AI"), "normal");
  assert.equal(answerIntent(text, "那上海呢？", "future"), "future");
  assert.deepEqual(unpackAnswer("old message"), { content: "old message" });
  const chats = upsertLocalChat([], "intent-test", [{ role: "user", content: "那上海呢？" }, { role: "assistant", content: text, intent: "future" }]);
  assert.equal(parseLocalChats(JSON.stringify(chats))[0].messages[1].intent, "future");
});
