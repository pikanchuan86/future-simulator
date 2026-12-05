import { test } from "node:test";
import assert from "node:assert/strict";
import { questionKind } from "../question";
import { INTENT_POLICY_VERSION, routeIntent } from "../intent-router.server";

const previous = "未来三年AI会怎样影响程序员？";
const env = { JEV_ENABLED: "true", TYPESAFE_API_KEY: "test-key" };
const boundaryCases: [string, "normal" | "future", string?][] = [
  ["给下面的文章起标题：未来十年人口结构的变化。", "normal"],
  ["请为这篇关于未来教育的文章拟三个标题。", "normal"],
  ["帮我给这段预测起一个标题", "normal", previous],
  ["用一句话总结你刚才的预测。", "normal", previous],
  ["请用三句话概括上述未来情景。", "normal", previous],
  ["简要总结刚才的预测。", "normal", previous],
  ["如果本金一万、年利率5%，三年后本息多少？按固定利率计算。", "normal"],
  ["给定本金10000元、年利率固定为5%，复利三年后本息多少？", "normal"],
  ["按年利率3%、本金一万计算，五年后到期利息多少？", "normal"],
  ["At a fixed annual interest rate of 5%, what will a $10000 deposit be worth in three years?", "normal"],
  ["这个判断什么时候可能失效？", "future", previous],
  ["什么证据能推翻你的结论？", "future", previous],
  ["怎样才能证伪你刚才的结论？", "future", previous],
  ["Which evidence would invalidate that prediction?", "future", previous],
];

test("four boundary families and wording variants work without Jev", async () => {
  for (const [text, kind, prior] of boundaryCases) {
    assert.equal(questionKind(text, prior), kind, text);
    const route = await routeIntent([...(prior ? [{ role: "user", content: prior }] : []), { role: "user", content: text }], { env: {} });
    assert.equal(route.kind, kind, text);
    assert.equal(route.rulesKind, kind);
    assert.equal(route.jevKind, null);
    assert.equal(route.disagreement, null);
  }
});

test("boundary rules do not swallow actual forecasts or unrelated expiry questions", () => {
  for (const text of ["给我预测未来AI起标题工具会怎样发展", "未来五年AI拟标题工具的趋势怎样？", "请预测未来利率会不会下降", "如果本金一万、年利率5%，但利率未来可能怎么变化？", "预测按固定利率5%计算的收益能否实现"])
    assert.equal(questionKind(text), "future", text);
  for (const text of ["我的登录凭证什么时候失效？", "这个公式什么时候失效？", "这个判断什么时候可能失效？"])
    assert.equal(questionKind(text, "解释一下复利的计算公式"), "normal", text);
  assert.equal(questionKind("请总结这个判断失效的条件", previous), "normal");
});

test("low confidence and network failure preserve every boundary rule", async () => {
  for (const [text, expected, prior] of boundaryCases) {
    const messages = [...(prior ? [{ role: "user", content: prior }] : []), { role: "user", content: text }];
    const opposite = expected === "normal" ? "future" : "normal";
    const fetcher: typeof fetch = async () => Response.json({ answers: { intent: { type: "choice", choice: opposite, confidence: .2,
      probabilities: { [expected]: .4, [opposite]: .6 } } } });
    const low = await routeIntent(messages, { env, fetch: fetcher });
    assert.equal(low.kind, expected, text);
    assert.equal(low.reason, "low_confidence");
    assert.equal(low.jevKind, opposite);
    assert.equal(low.confidence, .2);
    assert.equal(low.disagreement, true);
    const failure = await routeIntent(messages, { env, fetch: async () => { throw new Error("offline"); } });
    assert.equal(failure.kind, expected, text);
    assert.equal(failure.jevKind, null);
    assert.equal(failure.disagreement, null);
  }
});

test("comparison records distinguish agreement, disagreement, fallback and unavailable", async () => {
  for (const [choice, confidence, kind, source, disagreement] of [
    ["normal", .98, "normal", "jev", false],
    ["future", .98, "future", "jev", true],
    ["future", .2, "normal", "rules", true],
    ["normal", .2, "normal", "rules", false],
  ] as const) {
    const route = await routeIntent([{ role: "user", content: "你好 private-question@example.com" }], { env,
      fetch: async () => Response.json({ answers: { intent: { type: "choice", choice, confidence,
        probabilities: { [choice]: .9, [choice === "normal" ? "future" : "normal"]: .1 } } } }),
    });
    assert.deepEqual({ kind: route.kind, source: route.source, disagreement: route.disagreement }, { kind, source, disagreement });
    assert.equal(route.rulesKind, "normal");
    assert.equal(route.jevKind, choice);
    assert.equal(route.policyVersion, INTENT_POLICY_VERSION);
    assert.ok(!JSON.stringify(route).includes("private-question"));
    assert.ok(!JSON.stringify(route).includes("test-key"));
    assert.ok(!("content" in route || "messages" in route || "state" in route));
  }
  const invalid = await routeIntent([{ role: "user", content: "你好" }], { env, fetch: async () => Response.json({ answers: { intent: { choice: "malformed" } } }) });
  assert.equal(invalid.jevKind, null);
  assert.equal(invalid.disagreement, null);
});
