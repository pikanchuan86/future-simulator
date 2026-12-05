import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseAnswer, fallbackFutureAnswer, normalizeResultHeader } from "../parse-answer";
import { questionKind } from "../question";
import { sanitizeAssistantText } from "../sanitize";
import { truncateMessages } from "../truncate-messages";
import { dueReviewRecords, sortRecordsForReview } from "../records";
import { hasAssistantFailure, isReviewablePrediction } from "../answer-status";

describe("failed answers", () => {
  it("never turns explicit failures into fallback predictions", () => {
    for (const text of ["**[错误]** 推演引擎现在有点忙,请稍后重试。", "*[错误]** 推演引擎现在有点忙,请稍后重试。", "正文已经开始。\n\n**[错误]** 回答被中断。", "[推演出错] 没有返回", "[Error] Unavailable"]) {
      assert.equal(hasAssistantFailure(text), true);
      assert.equal(fallbackFutureAnswer(text), null);
      assert.equal(isReviewablePrediction({ headline: "已有结论", body: text }), false);
    }
  });
  it("rejects old failures already wrapped in a future header", () => {
    const headline = "*[错误]** 推演引擎现在有点忙,请稍后重试。";
    const body = '```future\n' + JSON.stringify({ headline }) + '\n```';
    assert.equal(normalizeResultHeader({ headline }), null);
    assert.equal(hasAssistantFailure(body), true);
    assert.equal(isReviewablePrediction({ headline, body }), false);
  });
  it("keeps genuine predictions about errors or outages", () => {
    const headline = "未来软件错误与服务中断会怎样影响企业？";
    assert.equal(hasAssistantFailure(headline), false);
    assert.equal(isReviewablePrediction({ headline, body: "系统出错是一种风险，而不是当前请求失败。" }), true);
  });
});

describe("parseAnswer", () => {
  it("parses fenced future block", () => {
    const content = '```future\n{"headline":"测试","paths":[]}\n```\n\n正文';
    const { header, body, awaiting } = parseAnswer(content);
    assert.equal(header?.headline, "测试");
    assert.equal(body, "正文");
    assert.equal(awaiting, false);
  });

  it("detects streaming future block", () => {
    const content = '```future\n{"headline":"';
    const { awaiting } = parseAnswer(content);
    assert.equal(awaiting, true);
  });

  it("normalizes numeric model fields before rendering", () => {
    const header = normalizeResultHeader({
      headline: "测试结论",
      credibility: 0.75,
      paths: [{ name: "主路径", prob: 0.45, summary: "逐步发生" }],
      followups: ["继续追问", { invalid: true }],
    });
    assert.equal(header?.credibility, "较高");
    assert.equal(header?.paths?.[0].prob, "45%");
    assert.deepEqual(header?.followups, ["继续追问"]);
  });

  it("drops malformed nested model fields", () => {
    const header = normalizeResultHeader({
      headline: "测试结论",
      credibility: { score: 0.8 },
      paths: [{ name: { invalid: true }, prob: [] }, null],
      sources: [{ title: { invalid: true }, url: null }],
    });
    assert.equal(header?.credibility, undefined);
    assert.equal(header?.paths, undefined);
    assert.equal(header?.sources, undefined);
  });

  it("normalizes structured stock candidates", () => {
    const header = normalizeResultHeader({
      headline: "研究候选",
      criteria: ["ROE", "自由现金流"],
      data_as_of: "2026-08-24",
      candidates: [
        {
          symbol: "700.HK",
          name: "示例公司",
          metrics: { ROE: 18.2, PE: "12x" },
          reasons: ["现金流为正"],
          risks: ["周期波动"],
        },
      ],
    });
    assert.equal(header?.candidates?.[0].symbol, "700.HK");
    assert.equal(header?.candidates?.[0].metrics?.ROE, "18.2");
    assert.deepEqual(header?.criteria, ["ROE", "自由现金流"]);
  });
});

describe("fallbackFutureAnswer", () => {
  it("extracts headline from markdown heading", () => {
    const r = fallbackFutureAnswer("## AI will grow\n\nDetails here.");
    assert.ok(r?.header.headline?.includes("AI will grow"));
  });

  it("does not use a section label as the headline", () => {
    const parsed = fallbackFutureAnswer(
      "## 一、问题重述与边界\n\n推演对象是未来三年程序员岗位。\n\n**核心结论：AI 会重写岗位边界，而不是简单消灭程序员。**",
    );
    assert.equal(parsed?.header.headline, "AI 会重写岗位边界，而不是简单消灭程序员。");
  });

  it("does not use a generic report heading as the headline", () => {
    const parsed = fallbackFutureAnswer(
      "## 推演正文\n\n## 当前状态锚点\n\nAI 工具已经进入开发工作流，程序员的价值正在向架构与审查迁移。",
    );
    assert.notEqual(parsed?.header.headline, "推演正文");
    assert.notEqual(parsed?.header.headline, "当前状态锚点");
  });
});

describe("questionKind", () => {
  it("classifies future questions", () => {
    assert.equal(questionKind("AI 十年后会怎样"), "future");
  });
  it("treats personal fortune as ordinary chat, not a special product mode", () => {
    assert.equal(questionKind("我今年的运势如何"), "normal");
  });
  it("classifies normal chat", () => {
    assert.equal(questionKind("帮我写一封邮件"), "normal");
  });
  it("still treats a life-path forecast as a future question", () => {
    assert.equal(questionKind("我未来三年的事业会怎么走"), "future");
  });
});

describe("sanitizeAssistantText", () => {
  it("removes internal routing lines", () => {
    const out = sanitizeAssistantText("正常回答\n这是未来推演类问题\n继续");
    assert.ok(!out.includes("未来推演类"));
    assert.ok(out.includes("正常回答"));
  });

  it("keeps normal English prose", () => {
    const line = "This belongs to a broader trend in the industry.";
    assert.equal(sanitizeAssistantText(line), line);
  });
});

describe("truncateMessages", () => {
  it("keeps recent messages within limit", () => {
    const msgs = Array.from({ length: 25 }, (_, i) => ({
      role: "user" as const,
      content: `msg ${i}`,
    }));
    const out = truncateMessages(msgs);
    assert.ok(out.length <= 20);
    assert.equal(out[out.length - 1].content, "msg 24");
  });
});

describe("dueReviewRecords", () => {
  const now = Date.parse("2026-09-03T00:00:00.000Z");

  it("only returns pending records whose review date has arrived", () => {
    const due = dueReviewRecords(
      [
        { verdict: "pending", reviewAt: now - 86400000, createdAt: 1, id: "due" },
        { verdict: "pending", reviewAt: now + 86400000, createdAt: 2, id: "later" },
        { verdict: "hit", reviewAt: now - 86400000, createdAt: 3, id: "done" },
      ],
      now,
    );
    assert.deepEqual(
      due.map((r) => r.id),
      ["due"],
    );
  });

  it("sorts history so due pending records come first", () => {
    const sorted = sortRecordsForReview(
      [
        { verdict: "hit", reviewAt: now - 10, createdAt: 30, id: "old-hit" },
        { verdict: "pending", reviewAt: now + 10, createdAt: 20, id: "upcoming" },
        { verdict: "pending", reviewAt: now - 10, createdAt: 10, id: "due" },
      ],
      now,
    );
    assert.deepEqual(
      sorted.map((r) => r.id),
      ["due", "old-hit", "upcoming"],
    );
  });
});
