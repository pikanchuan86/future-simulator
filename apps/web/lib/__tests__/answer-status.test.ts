import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { hasAssistantFailure, isReviewablePrediction } from "../answer-status";
import { fallbackFutureAnswer, normalizeResultHeader, parseAnswer } from "../parse-answer";
import { sanitizeAssistantText } from "../sanitize";

const failureHeadline = "**[错误]** 推演引擎暂时不可用。";
const future = (header: unknown, body = "") =>
  `\`\`\`future\n${JSON.stringify(header, null, 2)}\n\`\`\`\n${body}`;

describe("legacy assistant failures", () => {
  for (const text of [
    "[错误] 服务不可用。",
    "[推演出错] 没有返回。",
    "[error] Unavailable",
    "  **[ERROR]** Unavailable",
    "\n\n## *[错误]** 请求失败。",
    "正文已经开始。\n\n**[错误]** 回答被中断。",
    "```text\n这是日志。\n```\n[错误] 回答被中断。",
    "~~~text\n这是日志。\n~~~~\n[ERROR] Interrupted",
    "未闭合的 ` 符号\n\n[错误] 回答被中断。",
    "未闭合的 ` 符号\n[错误] 回答被中断。",
    "转义的 \\` 符号\n[错误] 回答被中断。",
  ]) {
    it(`retains an explicit failure: ${JSON.stringify(text)}`, () => {
      assert.equal(hasAssistantFailure(text), true);
      assert.equal(fallbackFutureAnswer(text), null);
      assert.equal(isReviewablePrediction({ headline: "已有结论", body: text }), false);
    });
  }

  it("retains legacy failures in leading header formats", () => {
    const json = JSON.stringify({ headline: failureHeadline, paths: [] }, null, 2);
    for (const text of [
      future({ headline: failureHeadline }),
      `\n\n\`\`\`FUTURE\n${json}\n\`\`\`\n正文`,
      `~~~future\n${json}\n~~~`,
      `\`\`\`json\n${json}\n\`\`\``,
      `\`\`\`\n${json}\n\`\`\``,
      `${json}\n正文`,
      `\n  ${JSON.stringify({ headline: failureHeadline })}\n正文`,
      future({ headline: "[eRrOr] Unavailable" }),
      future({ headline: "[推演出错] 未完成。" }),
      future({ headline: "\n  [错误] 未完成。" }),
    ]) {
      assert.equal(hasAssistantFailure(text), true, text);
      assert.equal(fallbackFutureAnswer(text), null, text);
      assert.equal(isReviewablePrediction({ headline: "已有结论", body: text }), false, text);
    }
    assert.equal(normalizeResultHeader({ headline: failureHeadline }), null);
  });
});

describe("answer body structures", () => {
  const examples: Record<string, string> = {
    "backtick fence": "```log\n[ERROR] example log\n```",
    "tilde fence": "~~~log\n**[错误]** 示例日志\n~~~",
    "unlabelled fence": "```\n[推演出错] 示例日志\n```",
    "indented fence": "  ~~~text\n[ERROR] 示例\n  ~~~",
    "long fence with shorter inner fence": "````text\n```\n[ERROR] 示例\n````",
    "different fence characters": "```text\n~~~\n[ERROR] 示例\n```",
    "fence with trailing text is not a closer": "~~~text\n~~~ trailing text\n[ERROR] 示例\n~~~",
    "unclosed fence": "```text\n[ERROR] 示例",
    "quoted failure marker": "> [ERROR] 示例日志",
    "nested quotation": "> > **[错误]** 示例日志",
    "lazy quote continuation": "> 日志原文：\n[ERROR] 示例日志",
    "quoted JSON": '> {"headline":"[ERROR] 示例日志"}',
    "quoted future block": '> ```future\n> {"headline":"[ERROR] 示例"}\n> ```',
    "inline marker": "`[ERROR]` 是日志级别。",
    "inline JSON": '`{"headline":"[ERROR] 示例"}` 是示例数据。',
    "multiline inline code": "示例 `日志\n[ERROR] 示例\n` 结束。",
    "double backtick inline code": "示例 ``含 ` 符号\n[ERROR] 示例\n`` 结束。",
    "unmatched tick before valid code span": "单个 ` 是文字，后面是 ``日志\n[ERROR] 示例\n``。",
    "indented code": "    [ERROR] 示例日志",
    "JSON code sample": '```typescript\nconst value = {"headline":"[ERROR] 示例"};\n```',
    "future sample after prose": future({ headline: "[ERROR] 示例" }),
    "ordinary headline text": '日志字段 "headline": "[ERROR] 示例" 表示旧消息。',
  };

  for (const [name, example] of Object.entries(examples)) {
    it(`keeps a prediction containing ${name}`, () => {
      const body = `## 正常预测结论\n\n${example}\n\n后续分析仍然有效。`;
      for (const text of [body, sanitizeAssistantText(body), future({ headline: "正常预测结论" }, body)]) {
        assert.equal(hasAssistantFailure(text), false, text);
        assert.equal(isReviewablePrediction({ headline: "正常预测结论", body: text }), true, text);
      }
      assert.equal(fallbackFutureAnswer(body)?.header.headline, "正常预测结论");
      const parsed = parseAnswer(future({ headline: "正常预测结论" }, body));
      assert.equal(parsed.header?.headline, "正常预测结论");
      assert.equal(parsed.body, body);
      assert.equal(parsed.awaiting, false);
    });
  }

  it("does not treat protected content at the start as a failure", () => {
    for (const text of [
      "```text\n[ERROR] 日志\n```",
      "~~~text\n[ERROR] 日志\n~~~",
      '> {"headline":"[ERROR] 示例"}',
      '`{"headline":"[ERROR] 示例"}`',
      '```{"headline":"[ERROR] 示例"}```',
      "`示例\n[ERROR] 日志\n`",
      '    {"headline":"[ERROR] 缩进代码"}',
      '\n\n  \t{"headline":"[ERROR] 缩进代码"}',
      '\t[ERROR] 缩进代码',
    ]) {
      assert.equal(hasAssistantFailure(text), false, text);
    }
  });

  it("does not let a preceding structure hide a real failure", () => {
    for (const prefix of [
      "~~~text\n[ERROR] 日志\n~~~",
      "````text\n```\n[ERROR] 日志\n````",
      "> [ERROR] 日志",
      "`[ERROR] 日志`",
      "`日志\n[ERROR] 示例\n`",
      future({ headline: "正常结论" }),
    ]) {
      assert.equal(hasAssistantFailure(`${prefix}\n\n[错误] 真正失败。`), true, prefix);
    }
  });
});

describe("structured header false positives", () => {
  it("only inspects the top-level headline of an actual leading header", () => {
    for (const header of [
      { headline: "正常预测", sources: [{ headline: "[ERROR] 引用" }] },
      { headline: "正常预测", paths: [{ name: "示例", headline: "[错误] 示例" }] },
      { headline: { headline: "[ERROR] 非字符串" } },
      { metadata: { headline: "[ERROR] 嵌套字段" } },
      { headline: '解释 "headline": "[ERROR] 示例" 这个字段' },
      { headline: "`[ERROR]` 是日志级别" },
      { headline: "> [错误] 引用" },
      [{ headline: "[ERROR] 数组" }],
    ]) {
      assert.equal(hasAssistantFailure(future(header)), false, JSON.stringify(header));
    }
  });

  it("does not extract a failure headline from malformed or incomplete JSON", () => {
    for (const raw of [
      '{"headline":"[ERROR] 示例",}',
      '{"headline":"[ERROR] 未完成',
      '说明文字 "headline": "[ERROR] 示例"',
    ]) {
      assert.equal(hasAssistantFailure(`\`\`\`future\n${raw}\n\`\`\``), false, raw);
    }
  });

  it("handles braces and escapes in a leading raw JSON header", () => {
    const header = { headline: "正常结论", example: '} \\" {', nested: { headline: "[ERROR] 示例" } };
    assert.equal(hasAssistantFailure(`${JSON.stringify(header)}\n\n正文。`), false);
    assert.equal(hasAssistantFailure(`${JSON.stringify(header)}\n\n[错误] 真实失败。`), true);
    assert.equal(hasAssistantFailure(`${JSON.stringify({ ...header, headline: failureHeadline })}\n正文`), true);
  });
});

it("scans large whitespace inputs within a generous time bound", (t) => {
  const target = fileURLToPath(new URL("../answer-status.ts", import.meta.url));
  // A child timeout also catches a synchronous regexp regression that blocks node:test's timers.
  const result = spawnSync(process.execPath, ["--import", "tsx", "--eval", `
    const { hasAssistantFailure } = require(${JSON.stringify(target)});
    const cases = [
      " ".repeat(2_000_000),
      "\`\`\`text\\n" + " \\t".repeat(1_000_000) + "\\n\`\`\`",
      "~~~text\\n" + " \\t\\n".repeat(100_000) + "~~~",
      "\`\`\`future\\n" + JSON.stringify({ headline: " ".repeat(2_000_000) + "正常结论" }) + "\\n\`\`\`",
    ];
    const start = performance.now();
    for (const content of cases) {
      if (hasAssistantFailure(content)) throw new Error("False failure on whitespace input");
    }
    const elapsedMs = performance.now() - start;
    if (elapsedMs >= 1000) throw new Error("Scan took " + elapsedMs + "ms; budget is 1000ms");
    console.log(JSON.stringify({ characters: cases.reduce((sum, text) => sum + text.length, 0), elapsedMs }));
  `], { encoding: "utf8", timeout: 5000, env: { ...process.env, TSX_DISABLE_CACHE: "1" } });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  const measurements = JSON.parse(result.stdout.trim()) as { characters: number; elapsedMs: number };
  t.diagnostic(`Scanned ${measurements.characters} characters in ${measurements.elapsedMs.toFixed(1)}ms (budget: 1000ms).`);
});
