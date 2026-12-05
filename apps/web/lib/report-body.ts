import { fromMarkdown } from "mdast-util-from-markdown";

type Path = { name: string; prob?: string; summary?: string };

/** Both the cards and prose use these same paths, including archived reports. */
export function canonicalReportBody(markdown: string, paths: Path[] = [], lang = "zh"): string {
  if (!paths.length) return markdown;
  const nodes = fromMarkdown(markdown).children;
  const sections = nodes.flatMap((node, index) => {
    if (node.type !== "heading") return [];
    const title = markdown.slice(node.position?.start.offset, node.position?.end.offset);
    return [{ index, node, title }];
  });
  const pathsHeading = /三条路径|未来多路径|可能路径|未来路径|情景路径|\b(?:three paths|paths|scenarios)\b/i;
  const signalsHeading = /观察信号|可观察|失效|signals|invalidation/i;
  const canonical = (depth: number) => `${"#".repeat(depth)} ${lang === "en" ? "Possible paths" : "可能路径"}\n\n` + paths.map((p, i) =>
    `${i + 1}. **${p.name.replace(/\s+/g, " ")}**${p.prob ? ` (${p.prob})` : ""}: ${p.summary || ""}`).join("\n") + "\n\n";
  const ranges: { start: number; end: number; depth: number }[] = [];
  for (const section of sections) {
    // Signals may mention paths or scenarios; they are never path prose.
    if (signalsHeading.test(section.title) || !pathsHeading.test(section.title)) continue;
    const start = section.node.position!.start.offset!;
    // Nested path headings are already covered by the outer section.
    if (ranges.length && start < ranges[ranges.length - 1].end) continue;
    const next = sections.find(n => n.index > section.index && (
      n.node.depth <= section.node.depth || signalsHeading.test(n.title)
    ));
    ranges.push({ start, end: next?.node.position?.start.offset ?? markdown.length, depth: section.node.depth });
  }
  if (ranges.length) {
    let result = "";
    let cursor = 0;
    // Read every slice from the original so removing a section cannot shift offsets.
    for (const [index, range] of ranges.entries()) {
      result += markdown.slice(cursor, range.start) + (index === 0 ? canonical(range.depth) : "");
      cursor = range.end;
    }
    return result + markdown.slice(cursor);
  }
  const signals = sections.find(s => signalsHeading.test(s.title));
  const at = signals?.node.position?.start.offset ?? markdown.length;
  return markdown.slice(0, at).trimEnd() + "\n\n" + canonical(signals?.node.depth ?? 3) + markdown.slice(at);
}
