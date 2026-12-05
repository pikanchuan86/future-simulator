import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { decodeString } from "micromark-util-decode-string";
import type { Nodes, Root, Text } from "mdast";

type Source = { url?: string };
type Edit = { start: number; end: number; value: string };

function validHttpUrl(url: string): boolean {
  // URL() alone repairs spaces, missing slashes and backslashes. Do not allow
  // those repairs, or normalize/truncate the string used for source matching.
  if (!/^https?:\/\/[^/?#]/i.test(url)
    || /[\s\u0000-\u001f\u007f-\u009f\\<>"`]/u.test(url)
    || /%(?![\da-f]{2})/i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Exact, complete HTTP(S) URL membership; no host, prefix or canonical matching. */
export function isGroundedSource(url: string, sources: readonly Source[] = []): boolean {
  return validHttpUrl(url) && sources.some(source => source.url === url);
}

const extensions = gfmFromMarkdown();
// GFM's fallback autolink transform drops positions. Apply it to individual text
// nodes below, so decoded entities/escapes can still be mapped to original bytes.
const positionedExtensions = extensions.map(extension => ({ ...extension, transforms: [] }));
const textTransforms = extensions.flatMap(extension => extension.transforms ?? []);

function bounds(node: Nodes): { start: number; end: number } {
  return { start: node.position!.start.offset!, end: node.position!.end.offset! };
}

function applyEdits(input: string, edits: Edit[], start = 0, end = input.length): string {
  let result = "";
  let cursor = start;
  // An outer edit owns its range. Never apply a nested/overlapping edit twice.
  for (const edit of edits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (edit.start < cursor || edit.start < start || edit.end > end) continue;
    result += input.slice(cursor, edit.start) + edit.value;
    cursor = edit.end;
  }
  return result + input.slice(cursor, end);
}

function codeSpan(value: string, inTable = false): string {
  if (!value) return "";
  // GFM splits table cells before parsing code spans: even a code pipe needs
  // escaping there. Backticks need a longer fence, not backslash escaping.
  if (inTable) value = value.replace(/\\?\|/g, "\\|");
  let longest = 0;
  for (const match of value.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  const fence = "`".repeat(longest + 1);
  const padding = /^`|`$|^ .* $/.test(value) ? " " : "";
  return fence + padding + value + padding + fence;
}

function escapeLabel(value: string): string {
  // Preserve existing escapes. Literal brackets must not become references once
  // the surrounding link is removed; '<' must not become HTML/an autolink.
  return value.replace(/\\[!-/:-@\[-`{-~]|[\[\]<]/g,
    token => token.length === 1 ? `\\${token}` : token);
}

function literalLinks(value: string): { start: number; end: number; url: string; label: string }[] {
  const tree: Root = { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value }] }] };
  for (const transform of textTransforms) transform(tree);
  const paragraph = tree.children[0];
  if (paragraph.type !== "paragraph") return [];
  const links = [];
  let cursor = 0;
  for (const child of paragraph.children) {
    const label = child.type === "text" ? child.value
      : child.type === "link" ? child.children.map(node => node.type === "text" ? node.value : "").join("") : "";
    if (child.type === "link") links.push({ start: cursor, end: cursor + label.length, url: child.url, label });
    cursor += label.length;
  }
  return links;
}

/** Map decoded text back to source, including entities, escapes and quote/list prefixes. */
function textOffsets(raw: string, value: string): { start: number; end: number }[] | undefined {
  const rawLines = raw.split(/(\r\n|\r|\n)/);
  const valueLines = value.split(/(\r\n|\r|\n)/);
  if (rawLines.length !== valueLines.length) return;
  const offsets: { start: number; end: number }[] = [];
  let sourceOffset = 0;
  for (let line = 0; line < rawLines.length; line++) {
    const source = rawLines[line];
    const decodedOffsets: { start: number; end: number }[] = [];
    let decoded = "";
    for (const match of source.matchAll(/\\[!-/:-@\[-`{-~]|&(?:#[xX][\da-fA-F]+|#\d+|[A-Za-z][\da-zA-Z]*);|[\s\S]/g)) {
      const text = decodeString(match[0]).replace(/\0/g, "�");
      const position = { start: sourceOffset + match.index!, end: sourceOffset + match.index! + match[0].length };
      decoded += text;
      for (let i = 0; i < text.length; i++) decodedOffsets.push(position);
    }
    // CommonMark strips container prefixes/continuation indentation, but not
    // characters inside a text line. Align the decoded line with its suffix.
    if (!decoded.endsWith(valueLines[line])) return;
    for (let i = decoded.length - valueLines[line].length; i < decodedOffsets.length; i++) offsets.push(decodedOffsets[i]);
    sourceOffset += source.length;
  }
  return offsets;
}

/**
 * Retain only retrieved HTTP(S) destinations, without reserializing the report.
 * Unknown links retain their labels plus a localized marker. Unknown reference
 * definitions are removed unless used by an image. Markdown images/diagrams and
 * code are preserved. Raw HTML hrefs are checked too; this is source grounding,
 * not a general HTML sanitizer.
 */
export function groundReportSources(markdown: string, sources: readonly Source[] = [], lang = "zh"): string {
  const allowed = new Set(sources.flatMap(source => source.url && validHttpUrl(source.url) ? [source.url] : []));
  const marker = lang === "en" ? " (Source unverified)" : "（来源未核实）";

  function pass(input: string): string {
    const tree = fromMarkdown(input, { extensions: [gfm()], mdastExtensions: positionedExtensions });
    const definitions = new Map<string, string>();
    const imageDefinitions = new Set<string>();
    const edits: Edit[] = [];
    const htmlAnchors: { grounded: boolean; opening: Edit; contentStart: number }[] = [];
    const opaqueRanges: { start: number; end: number }[] = [];
    const htmlRanges: { start: number; end: number }[] = [];
    const tableRanges: { start: number; end: number }[] = [];
    const collectDefinitions = (node: Nodes) => {
      if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
      if (node.type === "imageReference") imageDefinitions.add(node.identifier);
      if (node.type === "code" || node.type === "inlineCode" || node.type === "definition" || node.type === "image" || node.type === "imageReference") opaqueRanges.push(bounds(node));
      if (node.type === "link" && node.children.length) {
        opaqueRanges.push({ start: bounds(node.children[node.children.length - 1]).end, end: bounds(node).end });
      }
      if (node.type === "html") htmlRanges.push(bounds(node));
      if (node.type === "table") tableRanges.push(bounds(node));
      if ("children" in node) node.children.forEach(collectDefinitions);
    };
    collectDefinitions(tree);

    function text(node: Text, inactive: boolean, inTable: boolean): string {
      const range = bounds(node);
      const raw = input.slice(range.start, range.end);
      const links = literalLinks(node.value).filter(link => inactive || !allowed.has(link.url));
      if (!links.length) return inactive ? escapeLabel(raw) : raw;
      const offsets = textOffsets(raw, node.value);
      if (!offsets) {
        // Fail closed if a future parser changes its source-position convention.
        // Keep line/container prefixes intact, and make each affected line inert.
        return raw.replace(/[^\r\n]+/g, line => {
          const prefix = line.match(/^[ \t>]* /)?.[0] ?? "";
          return prefix + codeSpan(decodeString(line.slice(prefix.length)), inTable) + (inactive ? "" : marker);
        });
      }
      let result = "";
      let cursor = 0;
      for (const link of links) {
        const start = offsets[link.start].start;
        const end = offsets[link.end - 1].end;
        const gap = raw.slice(cursor, start);
        result += (inactive ? escapeLabel(gap) : gap) + codeSpan(link.label, inTable) + (inactive ? "" : marker);
        cursor = end;
      }
      return result + (inactive ? escapeLabel(raw.slice(cursor)) : raw.slice(cursor));
    }

    function inactive(node: Nodes, inTable: boolean): string {
      const range = bounds(node);
      if (node.type === "text") return text(node, true, inTable);
      if (node.type === "html") return "";
      if (node.type === "image" || node.type === "imageReference") return input.slice(range.start, range.end);
      if ("children" in node) {
        return applyEdits(input, node.children.map(child => ({ ...bounds(child), value: inactive(child, inTable) })), range.start, range.end);
      }
      return input.slice(range.start, range.end);
    }

    function label(node: Nodes, inTable: boolean): string {
      if (node.type === "image" || node.type === "imageReference") return codeSpan(node.alt ?? "", inTable);
      if (!("children" in node) || !node.children.length) return "";
      // GFM autolinks carry their own label offsets; avoid re-decoding their
      // literal value as Markdown (table escapes in particular differ here).
      if (node.type === "link" && input[bounds(node).start] !== "[") {
        return codeSpan(node.children.map(child => "value" in child ? child.value : "").join(""), inTable);
      }
      const first = bounds(node.children[0]).start;
      const last = bounds(node.children[node.children.length - 1]).end;
      return applyEdits(input, node.children.map(child => ({ ...bounds(child), value: inactive(child, inTable) })), first, last);
    }

    function html(raw: string): string {
      const changes: Edit[] = [];
      const wrappers: Edit[] = [];
      const blockedBlocks: { start: number; end: number }[] = [];
      // Scan tags while respecting quoted '>' and comments. Some valid HTML
      // hrefs are text in CommonMark (notably unquoted URLs), so scan the source
      // too, excluding mdast code and destinations/definitions.
      for (let at = 0; at < raw.length; at++) {
        if (raw[at] !== "<" || opaqueRanges.some(range => range.start <= at && at < range.end)) continue;
        const containingHtml = htmlRanges.find(range => range.start <= at && at < range.end);
        const escaped = /\\+$/.exec(raw.slice(0, at))?.[0].length ?? 0;
        if (!containingHtml && escaped % 2) continue;
        if (raw.startsWith("<!--", at)) {
          const end = raw.indexOf("-->", at + 4);
          at = end < 0 ? raw.length : end + 2;
          continue;
        }
        const tagName = /^<(\/?)([a-z][\w:-]*)/i.exec(raw.slice(at));
        if (!tagName) continue;
        let end = at + tagName[0].length;
        let quote = "";
        for (; end < raw.length; end++) {
          const character = raw[end];
          if (quote) {
            if (character === quote) quote = "";
          } else if (character === '"' || character === "'") quote = character;
          else if (character === ">") break;
        }
        if (end === raw.length) break;
        end++;
        const tag = raw.slice(at, end);
        const name = tagName[2].toLowerCase();
        const closing = !!tagName[1];
        const hrefs = [];
        if (!closing) {
          const attributes = tag.slice(tagName[0].length, -1);
          for (const attr of attributes.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
            if (/^(?:href|xlink:href)$/i.test(attr[1])) {
              // HTML attributes decode entities, but not Markdown backslashes.
              hrefs.push((attr[2] ?? attr[3] ?? attr[4] ?? "").replace(/&(?:#[xX][\da-fA-F]+|#\d+|[A-Za-z][\da-zA-Z]*);/g, decodeString));
            }
          }
        }
        if (name === "a" && closing) {
          const anchor = htmlAnchors.pop();
          if (anchor && !anchor.grounded) {
            const content = raw.slice(anchor.contentStart, at);
            // Use the same label logic as Markdown links when the HTML label is
            // inline content. This avoids joining its URL to following prose.
            const inline = fromMarkdown(content, { extensions: [gfm()], mdastExtensions: positionedExtensions });
            const paragraph = inline.children[0];
            const phraseOnly = inline.children.length === 1 && paragraph.type === "paragraph"
              && !content.includes("<") && !/\r|\n/.test(content);
            if (phraseOnly) {
              const shift = (node: Nodes) => {
                if (node.position) {
                  node.position.start.offset! += anchor.contentStart;
                  node.position.end.offset! += anchor.contentStart;
                }
                if ("children" in node) node.children.forEach(shift);
              };
              shift(paragraph);
              anchor.opening.value = "";
              const inTable = tableRanges.some(range => range.start <= at && at < range.end);
              const value = applyEdits(raw, paragraph.children.map(child => ({ ...bounds(child), value: inactive(child, inTable) })), anchor.contentStart, at);
              changes.push({ start: anchor.contentStart, end: at, value });
            }
            changes.push({ start: at, end, value: phraseOnly ? marker : " " });
          }
        } else if (name === "a" || hrefs.length) {
          const grounded = hrefs.length > 0 && hrefs.every(href => allowed.has(href));
          const opening = { start: at, end, value: marker };
          if (name === "a") htmlAnchors.push({ grounded, opening, contentStart: end });
          if (!grounded) {
            changes.push(opening);
            if (containingHtml) blockedBlocks.push(containingHtml);
          }
        } else {
          wrappers.push({ start: at, end, value: "" });
        }
        at = end - 1;
      }
      // Expose labels from an HTML block after removing its unsafe anchors;
      // otherwise ReactMarkdown would ignore the enclosing raw HTML wholesale.
      return applyEdits(raw, [...changes, ...wrappers.filter(wrapper =>
        blockedBlocks.some(block => block.start <= wrapper.start && wrapper.end <= block.end))]);
    }

    // HTML edits run first: GFM may split an unquoted href across several nodes.
    // Reparse before computing Markdown edits so those source ranges never overlap.
    const withoutHtmlLinks = html(input);
    if (withoutHtmlLinks !== input) return withoutHtmlLinks;

    function visit(node: Nodes, inLink = false, inTable = false): void {
      if (node.type === "code" || node.type === "inlineCode" || node.type === "image" || node.type === "imageReference") return;
      inTable ||= node.type === "table";
      const range = bounds(node);
      if (node.type === "definition") {
        if (!allowed.has(node.url) && !imageDefinitions.has(node.identifier)) {
          // Blank the definition, retaining newlines so subsequent definitions
          // cannot accidentally become ordinary paragraph continuation text.
          edits.push({ ...range, value: input.slice(range.start, range.end).replace(/[^\r\n]/g, "") });
        }
        return;
      }
      if (node.type === "link" || node.type === "linkReference") {
        const url = "url" in node ? node.url : definitions.get(node.identifier);
        if (!url || !allowed.has(url)) {
          edits.push({ ...range, value: label(node, inTable) + marker });
          return;
        }
        inLink = true;
      }
      if (node.type === "html") return;
      if (node.type === "text" && !inLink) {
        const raw = input.slice(range.start, range.end);
        const value = text(node, false, inTable);
        if (raw !== value) edits.push({ ...range, value });
      } else if ("children" in node) {
        node.children.forEach(child => visit(child, inLink, inTable));
      }
    }
    visit(tree);
    return applyEdits(input, edits);
  }

  // Removing a wrapper can expose Markdown that was previously literal (e.g.
  // HTML-block text). Finish that work here, not on the next history render.
  let result = markdown;
  for (;;) {
    const next = pass(result);
    if (next === result) return result;
    result = next;
  }
}
