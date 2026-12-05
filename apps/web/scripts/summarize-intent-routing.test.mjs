import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeRouting } from './summarize-intent-routing.mjs'

const base = { rulesKind: 'normal', jevKind: 'normal', policyVersion: 'test', recordedAt: '2026-10-14T00:00:00Z', source: 'jev', reason: 'accepted' }
const line = (overrides = {}) => '[intent-route] ' + JSON.stringify({ ...base, ...overrides })

test('disagreement denominator excludes unavailable, legacy and malformed decisions', async () => {
  const stats = await summarizeRouting([
    line(), line({ jevKind: 'future' }), line({ jevKind: 'future', source: 'rules', reason: 'low_confidence' }),
    line({ jevKind: null, source: 'rules', reason: 'timeout' }), '[intent-route] {"source":"jev"}', 'bad', '[intent-route] broken',
  ])
  assert.equal(stats.records, 4)
  assert.equal(stats.compared, 3)
  assert.equal(stats.disagreements, 2)
  assert.equal(stats.jevOverrides, 1)
  assert.equal(stats.rulesRetained, 1)
  assert.equal(stats.unavailable, 1)
  assert.equal(stats.legacySkipped, 1)
  assert.equal(stats.disagreementRate, 2 / 3)
})

test('time filters and empty samples never imply zero disagreement', async () => {
  const stats = await summarizeRouting([line(), line({ recordedAt: '2026-10-15T00:00:00Z' })], Date.parse('2026-10-14T12:00:00Z'))
  assert.equal(stats.records, 1)
  assert.equal((await summarizeRouting([])).disagreementRate, null)
})
