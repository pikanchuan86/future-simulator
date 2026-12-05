import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

export async function summarizeRouting(lines, since = null) {
  const summary = { records: 0, compared: 0, disagreements: 0, jevOverrides: 0,
    rulesRetained: 0, unavailable: 0, legacySkipped: 0, disagreementRate: null,
    source: {}, reasons: {}, policies: {} }
  const count = (counts, key) => { counts[key] = (counts[key] || 0) + 1 }
  for await (const line of lines) {
    const marker = '[intent-route] '
    const start = line.indexOf(marker)
    if (start < 0) continue
    let record
    try { record = JSON.parse(line.slice(start + marker.length)) } catch { continue }
    if (!record || typeof record !== 'object') continue
    if (!['normal', 'future'].includes(record.rulesKind) || !record.policyVersion) { summary.legacySkipped++; continue }
    if (since !== null && (!Number.isFinite(Date.parse(record.recordedAt)) || Date.parse(record.recordedAt) < since)) continue
    if (!['rules', 'jev'].includes(record.source)) continue
    summary.records++
    count(summary.source, record.source)
    count(summary.reasons, record.reason)
    count(summary.policies, record.policyVersion)
    if (!['normal', 'future'].includes(record.jevKind)) { summary.unavailable++; continue }
    summary.compared++
    if (record.rulesKind !== record.jevKind) {
      summary.disagreements++
      if (record.source === 'jev') summary.jevOverrides++
      else summary.rulesRetained++
    }
  }
  summary.disagreementRate = summary.compared ? summary.disagreements / summary.compared : null
  return summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [path, sinceArg] = process.argv.slice(2)
  if (!path || (sinceArg && !Number.isFinite(Date.parse(sinceArg)))) {
    console.error('Usage: node summarize-intent-routing.mjs WEB_LOG [SINCE_ISO_TIMESTAMP]')
    process.exitCode = 1
  } else {
    const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity })
    console.log(JSON.stringify(await summarizeRouting(lines, sinceArg ? Date.parse(sinceArg) : null), null, 2))
  }
}
