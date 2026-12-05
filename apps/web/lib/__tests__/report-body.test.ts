import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalReportBody } from "../report-body";

const paths = [
  { name: "基准\n路径", prob: "中", summary: "逐步变化，先验证需求。" },
  { name: "加速路径", prob: "低", summary: "政策提前落地。" },
  { name: "延后路径", summary: "成本下降慢于预期。" },
];
const pathList = "1. **基准 路径** (中): 逐步变化，先验证需求。\n"
  + "2. **加速路径** (低): 政策提前落地。\n"
  + "3. **延后路径**: 成本下降慢于预期。\n\n";
const englishPaths = [
  { name: "Base case", prob: "60%", summary: "Adoption grows gradually." },
  { name: "Upside", prob: "25%", summary: "Costs fall sooner." },
  { name: "Downside", prob: "15%", summary: "Demand stalls." },
];
const englishPathList = "1. **Base case** (60%): Adoption grows gradually.\n"
  + "2. **Upside** (25%): Costs fall sooner.\n"
  + "3. **Downside** (15%): Demand stalls.\n\n";

function assertCanonical(markdown: string, expected: string, inputPaths: Parameters<typeof canonicalReportBody>[1] = paths, lang = "zh") {
  const result = canonicalReportBody(markdown, inputPaths, lang);
  assert.equal(result, expected, "only the path sections should change");
  assert.equal(canonicalReportBody(result, inputPaths, lang), result, "normalization must be idempotent");
}

for (const { label, inputPaths, list, title, nestedTitle, canonicalTitle, prefix, suffix, lang } of [
  {
    label: "Chinese",
    inputPaths: paths,
    list: pathList,
    title: "二、未来多路径",
    nestedTitle: "三条路径",
    canonicalTitle: "可能路径",
    prefix: "### 当前状态\n\n已核实的事实。\n\n",
    suffix: "### 观察信号\n\n订单连续增长。\n\n### 失效条件\n\n需求连续下降。\n\n### 附录\n\n",
    lang: "zh",
  },
  {
    label: "English",
    inputPaths: englishPaths,
    list: englishPathList,
    title: "2. Scenarios",
    nestedTitle: "Three paths",
    canonicalTitle: "Possible paths",
    prefix: "### Current state\n\nVerified facts.\n\n",
    suffix: "### Observable signals\n\nOrders keep growing.\n\n### Invalidation\n\nDemand falls.\n\n### Appendix\n\n",
    lang: "en",
  },
]) {
  test(`${label} nested path ranges preserve the entire long trailing body`, () => {
    const tail = suffix + Array.from({ length: 300 }, (_, i) => `Evidence ${i}: 保留原始事实与来源 🔎.\n`).join("") + "END";
    const body = prefix + `### ${title}\n\nObsolete overview.\n\n`
      + `#### ${nestedTitle}\n\nObsolete child.\n\n`
      + "##### Possible paths\n\nObsolete grandchild.\n\n" + tail;
    assertCanonical(body, prefix + `### ${canonicalTitle}\n\n` + list + tail, inputPaths, lang);
  });

  test(`${label} fourth-level paths keep peer sections on repeated normalization`, () => {
    const tail = "#### Evidence\n\nThis ordinary peer section must remain.\n\n" + suffix;
    const body = prefix + `#### ${title}\n\nObsolete path.\n\n` + tail;
    assertCanonical(body, prefix + `#### ${canonicalTitle}\n\n` + list + tail, inputPaths, lang);
  });

  test(`${label} new paths use the depth of fourth-level signals`, () => {
    const tail = suffix.replace(/^### /gm, "#### ");
    assertCanonical(prefix + tail, prefix + `#### ${canonicalTitle}\n\n` + list + tail, inputPaths, lang);
  });

  test(`${label} nested signals and invalidation survive path replacement`, () => {
    const tail = suffix.replace(/^### /gm, "#### ");
    const body = prefix + `### ${title}\n\nObsolete overview.\n\n`
      + `#### ${nestedTitle}\n\nObsolete child.\n\n` + tail;
    assertCanonical(body, prefix + `### ${canonicalTitle}\n\n` + list + tail, inputPaths, lang);
  });

  test(`${label} independent path sections collapse without deleting intervening prose`, () => {
    const between = "### Evidence\n\nKeep this reasoning.\n\n";
    const body = prefix + `#### ${title}\n\nOld first path.\n\n` + between
      + `### ${nestedTitle}\n\nOld second path.\n\n`
      + "#### Possible paths\n\nOld nested path.\n\n" + suffix;
    assertCanonical(body, prefix + `#### ${canonicalTitle}\n\n` + list + between + suffix, inputPaths, lang);
  });
}

for (const depth of [1, 2, 3, 4, 5, 6]) {
  test(`existing depth-${depth} paths retain their heading depth and ordinary peer body`, () => {
    const heading = "#".repeat(depth);
    const tail = `${heading} Supporting evidence\n\nA separate section, not path prose.\n\n`;
    assertCanonical(`${heading} Possible paths\n\nOld path.\n\n` + tail,
      `${heading} Possible paths\n\n` + englishPathList + tail, englishPaths, "en");
  });
}

test("setext path headings retain their parsed depth", () => {
  const tail = "观察信号\n--------\n\n观测值。\n\n失效条件\n--------\n\n反例。";
  assertCanonical("未来路径\n--------\n\n旧路径。\n\n" + tail, "## 可能路径\n\n" + pathList + tail);
});

test("invalidation headings take priority over path keywords", () => {
  const tail = "#### Invalidation scenarios\n\nKeep this counterexample.\n\n"
    + "#### Signals for possible paths\n\nKeep this indicator.\n\n"
    + "#### 可能路径的失效条件\n\n必须保留的反例。\n\n";
  assertCanonical("### Scenarios\n\nOld scenario.\n\n" + tail,
    "### Possible paths\n\n" + englishPathList + tail, englishPaths, "en");
});

test("new paths precede invalidation when it is the only signal heading", () => {
  const prefix = "### 当前状态\n\n事实。\n\n";
  const tail = "##### 失效条件\n\n出现反例。\n\n##### 后续安排\n\n继续观测。";
  assertCanonical(prefix + tail, prefix + "##### 可能路径\n\n" + pathList + tail);
});

test("fenced fake path and signal headings remain literal code", () => {
  const prefix = "### 当前状态\n\n参考示例如下。\n\n"
    + "````markdown\n### 三条路径\n### 观察信号\n```\n#### 失效条件\n````\n\n"
    + "~~~markdown\n# Scenarios\n## Signals\n~~~\n\n";
  const tail = "##### 观察信号\n\n真正的观测值。\n\n##### 失效条件\n\n真正的反例。";
  assertCanonical(prefix + tail, prefix + "##### 可能路径\n\n" + pathList + tail);
});

test("fenced fake headings do not truncate an existing path section", () => {
  const body = "### Paths\n\nObsolete prose.\n\n```markdown\n### Signals\n### Scenarios\n```\n\n"
    + "Obsolete continuation.\n\n### Signals\n\nKeep actual observations.";
  assertCanonical(body, "### Possible paths\n\n" + englishPathList + "### Signals\n\nKeep actual observations.",
    englishPaths, "en");
});

test("quoted and listed headings are not top-level report sections", () => {
  const prefix = "> ### Possible paths\n> A quotation.\n\n- ### Scenarios\n\n  A list item.\n\n";
  const tail = "#### Signals\n\nActual observation.";
  assertCanonical(prefix + tail, prefix + "#### Possible paths\n\n" + englishPathList + tail, englishPaths, "en");
});

test("without path or signal headings the existing format appends a third-level section", () => {
  assertCanonical("### 当前状态\n\n事实。\n\n", "### 当前状态\n\n事实。\n\n### 可能路径\n\n" + pathList);
  assertCanonical("", "\n\n### 可能路径\n\n" + pathList);
});

test("an existing path section at end of file is replaced exactly once", () => {
  assertCanonical("引言。\n\n#### 未来路径\n\n旧结论。", "引言。\n\n#### 可能路径\n\n" + pathList);
});

test("names, optional fields, and input paths keep the established card-to-prose contract", () => {
  const inputPaths = [{ name: "  Base\tcase  ", prob: "high", summary: "Check **orders**." }, { name: "Alternative" }];
  const snapshot = structuredClone(inputPaths);
  const expected = "### Possible paths\n\n1. ** Base case ** (high): Check **orders**.\n2. **Alternative**: \n\n";
  assertCanonical("### Paths\n\nOld prose.", expected, inputPaths, "en");
  assert.deepEqual(inputPaths, snapshot, "canonicalization must not change paths used by the cards");
});

test("CRLF and non-ASCII text outside replaced ranges are preserved byte for byte", () => {
  const prefix = "前言 🧭\r\n\r\n";
  const tail = "#### 观察信号\r\n\r\n保留这些空格。  \r\n\r\n#### 失效条件\r\n\r\n尾部。\r\n";
  assertCanonical(prefix + "#### 三条路径\r\n\r\n旧内容。\r\n\r\n" + tail,
    prefix + "#### 可能路径\n\n" + pathList + tail);
});

test("empty or omitted paths return the original markdown verbatim", () => {
  for (const body of ["", "  \n\n", "#### 三条路径\n\n已有内容。\n\n#### 观察信号\n\n保留。\n", "```\n### Paths\n```\n"]) {
    assert.equal(canonicalReportBody(body, []), body);
    assert.equal(canonicalReportBody(body), body);
    assert.equal(canonicalReportBody(body, [], "en"), body);
  }
});
