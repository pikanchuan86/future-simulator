import test from 'node:test'
import assert from 'node:assert/strict'
import { runOwned } from './owned-run.mjs'
import { RequestTimeoutError } from '@deepseek-ai/dsh-sdk-client'

test('initialization timeout retries once without submitting a duplicate prompt', async () => {
  let starts = 0, runs = 0, closes = 0
  const events = []
  const runtime = {
    async start() { if (++starts === 1) throw new RequestTimeoutError('initialize timeout') },
    async run() { runs++; return { finalResponse: 'OK', events: [{ type: 'turn/end', data: { reason: { kind: 'completed' } } }] } },
    async close() { closes++ },
  }
  await runOwned(() => runtime, 'one prompt', 'one', e => events.push(e), new AbortController().signal)
  assert.deepEqual([starts, runs, closes], [2, 1, 1])
  assert.equal(events.filter(e => e.type === 'done').length, 1)
})

for (const [name, error, expectedStarts] of [
  ['repeated timeout', new RequestTimeoutError('initialize timeout'), 2],
  ['invalid configuration', new Error('bad config'), 1],
  ['unconfirmed cleanup', new AggregateError([new RequestTimeoutError('initialize timeout'), new Error('cleanup failed')]), 1],
]) {
  test(`${name} fails without ever submitting a prompt`, async () => {
    let starts = 0, runs = 0
    const runtime = { async start() { starts++; throw error }, async run() { runs++ }, async close() {} }
    await assert.rejects(runOwned(() => runtime, 'one prompt', 'one', () => {}, new AbortController().signal))
    assert.deepEqual([starts, runs], [expectedStarts, 0])
  })
}

test('cancellation during initialization prevents retry', async () => {
  const cancel = new AbortController()
  let starts = 0
  const runtime = {
    async start() { starts++; cancel.abort(); throw new RequestTimeoutError('initialize timeout') },
    async close() {},
  }
  await assert.rejects(runOwned(() => runtime, 'one prompt', 'one', () => {}, cancel.signal))
  assert.equal(starts, 1)
})

function fixture() {
  let finish
  let started
  const running = new Promise(resolve => { started = resolve })
  const runtime = {
    closed: 0,
    async start() {},
    run() { started(); return new Promise(resolve => { finish = resolve }) },
    async close() { this.closed++; finish?.({ events: [{ type: 'turn/end', data: { reason: { kind: 'aborted' } } }] }) },
  }
  return { runtime, running, complete: () => finish({ finalResponse: 'complete', events: [{ type: 'turn/end', data: { reason: { kind: 'completed' } } }] }) }
}

test('cancelling one owned runtime does not stop another', async () => {
  const a = fixture(), b = fixture(), cancel = new AbortController(), events = []
  const first = runOwned(() => a.runtime, 'A', 'A', e => events.push(e), cancel.signal)
  const rejected = assert.rejects(first)
  const second = runOwned(() => b.runtime, 'B', 'B', () => {}, new AbortController().signal)
  await a.running; await b.running
  cancel.abort()
  await rejected
  assert.equal(a.runtime.closed, 1)
  assert.equal(b.runtime.closed, 0)
  assert.deepEqual(events, [])
  b.complete(); await second
  assert.equal(b.runtime.closed, 1)
})

test('already-aborted requests never start runtime work', async () => {
  const a = fixture(), controller = new AbortController()
  controller.abort()
  await assert.rejects(runOwned(() => a.runtime, 'A', 'A', () => {}, controller.signal))
  assert.equal(a.runtime.closed, 1)
})
