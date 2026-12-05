import { normalizeResultHeader, parseAnswer, type ResultHeader } from "./parse-answer";
import { groundReportSources, isGroundedSource } from "./report-sources";
import { canonicalReportBody } from "./report-body";

/** Only the result event can supply retrieved sources for a newly generated report. */
export function groundReportAnswer(content: string, verified: ResultHeader | null, lang = "zh"): string {
  const parsed = parseAnswer(content);
  const header = verified ?? parsed.header;
  const sources = (verified?.sources ?? []).filter(source => source.url && isGroundedSource(source.url, verified?.sources));
  const rawBody = parsed.header ? parsed.body : content;
  const body = groundReportSources(header ? canonicalReportBody(rawBody, header.paths, lang) : rawBody, sources, lang);
  if (!header) return body;
  const grounded = normalizeResultHeader({ ...header, sources });
  return `\`\`\`future\n${JSON.stringify(grounded, null, 2)}\n\`\`\`\n\n${body}`;
}
