import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { groundReportSources, isGroundedSource } from "../report-sources";

const good = "https://evidence.example/report?id=42&version=2#results";
const bad = "https://invented.example/report";
const sources = [{ url: good }, {}, { url: "http://www.evidence.example/report" }];
const zh = "（来源未核实）";
const en = " (Source unverified)";

function render(markdown: string): string {
  return renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown));
}

function check(input: string, inputSources = sources, lang = "zh"): string {
  const output = groundReportSources(input, inputSources, lang);
  assert.equal(groundReportSources(output, inputSources, lang), output, "grounding must be idempotent");
  const html = render(output);
  for (const match of html.matchAll(/<a\b[^>]* href="([^"]*)"/g)) {
    const href = match[1].replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
    // remark-gfm footnotes generate their own local navigation, not sources.
    if (href.startsWith("#user-content-fn")) continue;
    assert.equal(isGroundedSource(href, inputSources), true, `unverified href survived rendering: ${href}\n${output}`);
  }
  return output;
}

test("source matching uses the complete valid HTTP(S) string", () => {
  assert.equal(isGroundedSource(good, sources), true);
  assert.equal(isGroundedSource("http://www.evidence.example/report", sources), true);
  assert.equal(isGroundedSource(good), false);
  for (const url of [
    "https://evidence.example", good + "-other", good.replace("42", "43"), good.replace("#results", "#other"),
    good.replace("https:", "http:"), good.replace("evidence.", "sub.evidence."),
    good.replace("evidence.example", "evidence.example.attacker.test"),
    good.replace("https://", "https://evidence.example@"),
    good.toUpperCase(), good.replace("report", "%72eport"), good + "/", ` ${good}`, `${good}\n`,
  ]) assert.equal(isGroundedSource(url, sources), false, url);
  assert.equal(isGroundedSource("https://evidence.example", [{ url: "https://evidence.example/" }]), false);
  assert.equal(isGroundedSource("https://evidence.example:443/", [{ url: "https://evidence.example/" }]), false);
});

test("invalid, repaired and non-HTTP URLs cannot be trusted even if listed", () => {
  for (const url of [
    "", " ", "javascript:alert(1)", "data:text/html,hello", "mailto:a@example.com", "ftp://example.com", "/relative", "#section",
    "//example.com", "http:example.com", "https:/example.com", "https:///example.com", "https://", "https://?x=y",
    "https://exa mple.com", "https://example.com/a b", "https://example.com\n/path", "https://example.com\t/path",
    "https://example.com\\@evil.test/", "https://example.com/%xx", "https://example.com/<a>", "https://[invalid]/", "https://example.com:99999/",
  ]) assert.equal(isGroundedSource(url, [{ url }]), false, JSON.stringify(url));
  for (const url of ["HTTP://example.com/a", "https://example.com/a%20b?q=a%26b#x", "https://例子.测试/资料", "http://[::1]:8080/a"]) {
    assert.equal(isGroundedSource(url, [{ url }]), true, url);
  }
});

test("full URLs are never clipped or matched by a shortened prefix", () => {
  const long = "https://evidence.example/" + "x".repeat(8000) + "?id=17#proof";
  assert.equal(isGroundedSource(long, [{ url: long }]), true);
  assert.equal(isGroundedSource(long + "x", [{ url: long }]), false);
  assert.equal(check(`[完整来源](${long})`, [{ url: long }]), `[完整来源](${long})`);
  assert.equal(check(`[截断来源](${long.slice(0, 500)})`, [{ url: long }]), `截断来源${zh}`);
});

test("grounded Markdown, autolinks, literals and references stay byte-for-byte intact", () => {
  const body = `# 标题\r\n\r\n[报告](${good} "原始标题")\r\n\r\n<${good}>\r\n\r\n${good}\r\n\r\n`
    + `www.evidence.example/report\r\n\r\n[参考][R] [R][] [R]\r\n\r\n[R]: <${good}> 'title'\r\n`;
  assert.equal(check(body), body);
});

test("unknown Markdown links retain formatted labels and localized marks", () => {
  assert.equal(check(`先 [报告](${bad} "claim")，再 [**加粗**与*强调*及\`inline\`](${bad})。`),
    `先 报告${zh}，再 **加粗**与*强调*及\`inline\`${zh}。`);
  assert.equal(check(`A [report](${bad}) and [known](${good}).`, sources, "en"), `A report${en} and [known](${good}).`);
});

test("bare URLs, angle autolinks and www literals become code plus a marker", () => {
  assert.equal(check(`见 ${bad}, <${bad}> 和 www.invented.example/path。`),
    `见 \`${bad}\`${zh}, \`${bad}\`${zh} 和 \`www.invented.example/path。\`${zh}`);
  assert.equal(check(`(${bad}/a(b)).`), `(\`${bad}/a(b)\`${zh}).`);
  assert.equal(check("user@invented.example <user@invented.example>"),
    `\`user@invented.example\`${zh} \`user@invented.example\`${zh}`);
});

test("unknown label URLs cannot autolink after removing their outer link", () => {
  for (const label of [bad, good, "www.invented.example", "user@invented.example", `**${bad}**`, `https&#58;//invented.example/report`]) {
    const output = check(`[${label}](${bad})`);
    assert.equal((render(output).match(/<a\b/g) ?? []).length, 0, label);
    assert.equal((output.match(/来源未核实/g) ?? []).length, 1, label);
  }
});

test("literal reference-like label brackets do not acquire a new destination", () => {
  for (const label of ["\\[safe\\]", "&lbrack;safe&rbrack;", "\\<https://invented.example\\>"]) {
    const output = check(`[${label}](${bad})\n\n[safe]: ${good}`);
    assert.equal((render(output).match(/<a\b/g) ?? []).length, 0, label);
  }
});

test("full, collapsed and shortcut references use the first case-insensitive definition", () => {
  const input = `[label][A B] [A B][] [A B]\n\n[a   b]: ${bad}\n[a b]: ${good}\n\n[known][ok]\n\n[ok]: ${good}`;
  const output = check(input);
  assert.match(output, new RegExp(`label${zh} A B${zh} A B${zh}`));
  assert.ok(!output.includes(bad));
  assert.ok(output.includes(`[a b]: ${good}`));
  assert.ok(output.includes(`[known][ok]`));
  assert.equal((render(output).match(/<a\b/g) ?? []).length, 1);
});

test("unused and multiline ungrounded reference definitions are neutralized", () => {
  const body = `Intro.\r\n\r\n[unused]:\r\n  <${bad}>\r\n  "untrusted title"\r\n[ok]: ${good}\r\n\r\n[ok]`;
  const output = check(body);
  assert.ok(!output.includes(bad));
  assert.ok(!output.includes("untrusted title"));
  assert.ok(output.includes(`[ok]: ${good}`));
  assert.equal((render(output).match(/<a\b/g) ?? []).length, 1);
  assert.equal((body.match(/\r\n/g) ?? []).length, (output.match(/\r\n/g) ?? []).length);
});

test("empty sources fail closed without changing inputs", () => {
  const list = [{ url: good }, {}, { url: bad }];
  const copy = structuredClone(list);
  assert.equal(groundReportSources(`[report](${good})`), `report${zh}`);
  groundReportSources(`[report](${good})`, list);
  assert.deepEqual(list, copy);
});

test("relative, fragment, unsafe scheme and malformed explicit destinations are inert", () => {
  for (const url of ["/report", "#report", "//evidence.example/report", "javascript:alert(1)", "data:text/html,hello", "mailto:x@example.com", "https:/bad.test", "https://bad.test/%zz"]) {
    assert.equal(check(`[label](${url})`, [{ url }]), `label${zh}`, url);
  }
});

test("code blocks and inline code remain exactly as written", () => {
  const body = `前 \`${bad}\` 和 \`[label](${bad})\`。\r\n\r\n`
    + "````md\r\n" + `[a](${bad})\r\n<${bad}>\r\n<a href="${bad}">HTML</a>\r\n[ref]: ${bad}\r\n\`\`\`\r\n` + "````\r\n\r\n"
    + `~~~md\n${bad}\n~~~\n\n    [a](${bad})\n    ${bad}\n\n`
    + `> \`\`<a href="${bad}">\`x\`</a>\`\`\n`;
  assert.equal(check(body), body);
});

test("ordinary prose, whitespace, unresolved references and HTML formatting are untouched", () => {
  for (const body of ["", "  \r\n\r\n", "# 标题\n\n正常文本，普通 www 字样。 [未定义]\n", "- one  \n- two\n\n---\n", "<span>普通文字</span>", "&amp; &lbrack;name&rbrack; **bold**", "\\[literal\\] \\*not-emphasis\\*"]) {
    assert.equal(check(body), body);
  }
});

test("HTML anchors are inert in both Markdown rendering and archived markup", () => {
  for (const body of [
    `<a href="${bad}">原标签</a>`, `<A HREF='${bad}'>原标签</A>`, `<a href=${bad}>原标签</a>`,
    `<a title="not > the end"\n href="${bad}">原标签</a>`, `<a href="https&#58;//invented.example/report">原标签</a>`,
    `<div><a href="${bad}">原标签</a></div>`, `<div>前 <a href="${bad}"><b>原标签</b></a> 后</div>`,
    `<a href="${bad}">原标签`, `<a href="${bad}"/>原标签`, `<a href="${good}" href="${bad}">原标签</a>`,
    `<svg><a xlink:href="${bad}">原标签</a></svg>`,
  ]) {
    const output = check(body);
    assert.ok(!/<(?:a|area|link)\b[^>]*(?:href|xlink:href)\s*=/i.test(output), output);
    assert.ok(render(output).includes("原标签"), output);
    assert.ok(output.includes(zh), output);
  }
});

test("exact grounded HTML anchors and encoded attributes are retained", () => {
  const body = `<a href="${good.replaceAll("&", "&amp;")}" title="T">报告</a>`;
  assert.equal(check(body), body);
});

test("HTML exposing Markdown or bare URL content is fully grounded in the same call", () => {
  const output = check(`<div><a href="${bad}">[label](${bad}) ${bad}</a></div>\n\nEND`);
  assert.ok(output.endsWith("\n\nEND"));
  assert.ok(render(output).includes("label"));
  assert.equal((render(output).match(/<a\b/g) ?? []).length, 0);
});

test("HTML inside inline code or a code label is never scanned as a tag", () => {
  const code = `\`<a href="${bad}">literal</a>\``;
  const output = check(`<a href="${bad}">原标签 ${code}</a> [${code}](${bad})`);
  assert.equal(output.split(code).length - 1, 2);
});

test("entity and escape based GFM links retain their surrounding text", () => {
  const variants = ["https&#58;//invented.example/report", "https\\://invented\\.example/report", "www&#46;invented.example/report", "user&#64;invented.example"];
  for (const value of variants) {
    const input = `开头 **保留** ${value}, 尾部。`;
    const output = check(input);
    assert.ok(output.startsWith("开头 **保留** "), output);
    assert.ok(output.endsWith(", 尾部。"), output);
    assert.equal((render(output).match(/<a\b/g) ?? []).length, 0, output);
  }
  const escapedGood = good.replace(":", "&#58;");
  assert.equal(check(`before ${escapedGood} after`), `before ${escapedGood} after`);
});

test("GFM tables, lists, blockquotes, headings and footnotes retain structure", () => {
  const input = `# [标题](${bad})\r\n\r\n> 第一行\r\n> 第二行 https&#58;//invented.example/report  \r\n> 第三行\r\n\r\n`
    + `- [ ] [待办](${bad})\r\n- [x] [确认](${good})\r\n\r\n`
    + `| A | B |\r\n| --- | --- |\r\n| [资料](${bad}) | https://invented.example/path |\r\n\r\n`
    + `文字[^1]。\r\n\r\n[^1]: [脚注来源](${bad})\r\n`;
  const output = check(input);
  assert.ok(output.includes(`> 第二行 \`https://invented.example/report\`${zh}  \r\n> 第三行`));
  assert.ok(output.includes(`- [ ] 待办${zh}\r\n- [x] [确认](${good})`));
  assert.ok(output.includes("| --- | --- |\r\n"));
  const html = render(output);
  for (const tag of ["<h1>", "<blockquote>", "<table>", "<thead>", "<tbody>", "<ul", "data-footnotes"]) assert.ok(html.includes(tag), tag);
});

test("multiline formatted labels preserve blockquote prefixes and inline code bytes", () => {
  const input = `> [**第一行**\r\n> 第二行 \`https://code.example\`](${bad})\r\n> 尾部\r\n`;
  assert.equal(check(input), `> **第一行**\r\n> 第二行 \`https://code.example\`${zh}\r\n> 尾部\r\n`);
});

test("adjacent, nested image and reference edits do not overlap", () => {
  const input = `[a](${bad})[b](${bad}) [![image](${bad})](${bad})\n\n![image][img]\n\n[img]: ${bad}\n\nEND`;
  const output = check(input);
  assert.ok(output.startsWith(`a${zh}b${zh} ![image](${bad})${zh}`));
  assert.ok(output.endsWith("\n\nEND"));
  assert.equal((render(output).match(/<img\b/g) ?? []).length, 2);
});

test("image and diagram destinations stay intact while shared text references are inert", () => {
  const images = `![图谱](${bad}/chart.png)\n\n![引用图谱][chart]\n\n[chart]: ${bad}/chart.svg\n`;
  assert.equal(check(images), images);
  const output = check(images + "\n[文本来源][chart]");
  assert.ok(output.includes(`![引用图谱][chart]`));
  assert.ok(output.endsWith(`文本来源${zh}`));
  assert.equal((render(output).match(/<img\b/g) ?? []).length, 2);
});

test("escaped pipes in URL labels do not split GFM table cells", () => {
  for (const value of ["https://invented.example/a\\|b", `[https://invented.example/a\\|b](${bad})`]) {
    const output = check(`| A | B |\n| --- | --- |\n| ${value} | tail |`);
    assert.equal((render(output).match(/<td>/g) ?? []).length, 2);
    assert.ok(render(output).includes("<code>https://invented.example/a|b</code>"));
    assert.ok(output.endsWith(" | tail |"));
  }
});

test("large untouched report tails and CRLF bytes are preserved", () => {
  const prefix = "# 原文\r\n\r\n";
  const tail = "\r\n\r\n" + Array.from({ length: 200 }, (_, i) => `记录 ${i} — **原始格式**。  \r\n`).join("");
  assert.equal(check(prefix + `[未查到](${bad})` + tail), prefix + `未查到${zh}` + tail);
});
