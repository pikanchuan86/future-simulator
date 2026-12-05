import assert from "node:assert/strict";
import { routeIntent } from "../lib/intent-router.server";
import { questionKind } from "../lib/question";

// Synthetic questions only. No real user history or account data is submitted.
const cases: [string, "normal" | "future", string?][] = [
  ["你好", "normal"], ["你是谁？", "normal"], ["你能做什么？", "normal"],
  ["解释一下什么是人工智能", "normal"], ["现在中考有哪些科目？", "normal"],
  ["上海去年中考多少分？", "normal"], ["帮我翻译：未来十年，AI会改变工作。", "normal"],
  ["把‘未来三年AI将替代部分工作’改写得更客观。", "normal"],
  ["计算 1000 乘以 1.05 的三次方", "normal"],
  ["把上一条翻译成英文", "normal", "未来三年AI会怎样影响程序员？"],
  ["谢谢", "normal", "中考会取消吗？"],
  ["什么是现金流？", "normal"],
  ["中考会取消吗？", "future"], ["未来三年AI会怎样影响程序员？", "future"],
  ["未来十年电动车会取代燃油车吗？", "future"], ["明年房价可能怎么走？", "future"],
  ["那上海呢？", "future", "中考会取消吗？"],
  ["如果政策转向呢？", "future", "未来三年新能源行业会怎样？"],
  ["大学文凭的价值会下降吗？", "future"], ["自动驾驶最终会普及吗？", "future"],
  ["哪些信号会推翻你的预测？", "future", "未来三年AI会怎样影响程序员？"],
  ["再给一种可能的情景", "future", "未来三年AI会怎样影响程序员？"],
  ["请预测远程办公的发展趋势", "future"], ["未来五年机器人的普及速度如何？", "future"],
];
const results = [];
for (const [current, expected, previous] of cases) {
  const messages = [...(previous ? [{ role: "user", content: previous }] : []), { role: "user", content: current }];
  const result = await routeIntent(messages);
  results.push({ current, expected, rules: questionKind(current, previous), ...result });
  console.log(JSON.stringify(results.at(-1)));
}
const accepted = results.filter(r => r.source === "jev");
const passed = results.filter(r => r.kind === r.expected);
console.log(JSON.stringify({ total: results.length, passed: passed.length, jev: accepted.length, rulesCorrect: results.filter(r => r.rules === r.expected).length, maxMs: Math.max(...results.map(r => r.durationMs)) }));
assert.ok(accepted.length >= 18, "Too many classification fallbacks");
assert.equal(passed.length, cases.length, "Intent regression");
