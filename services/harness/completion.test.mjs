import assert from 'node:assert/strict'
import test from 'node:test'
import { streamComplete } from './completion.mjs'
import { textNotification } from './live-stream.mjs'

test('SDK 0.2 live frames stream without reasoning or other-session leakage', async () => {
  const agent = { session: { id: 'test-session' } }
  assert.equal(textNotification({ agent, frame: { type: 'chunk', chunk: { type: 'reasoning-delta', text: 'private' } } }), undefined)
  const events = []
  const harness = { async run(_, { onNotification }) {
    onNotification(textNotification({ agent: { session: { id: 'another-session' } }, frame: { type: 'chunk', chunk: { type: 'text-delta', text: 'other user' } } }))
    for (const text of ['Live ', 'answer.']) {
      onNotification(textNotification({ agent, frame: { type: 'chunk', chunk: { type: 'text-delta', text } } }))
    }
    assert.deepEqual(events.map(e => e.text), ['Live ', 'answer.'])
    return { sessionId: 'test-session', finalResponse: 'Live answer.', events: [{ type: 'turn/end', data: { reason: { kind: 'completed' } } }] }
  } }
  await streamComplete(harness, 'hello', 'test-session', e => events.push(e))
  assert.deepEqual(events.map(e => e.type), ['text', 'text', 'done'])
})

function visibleText(events) {
  return events.reduce((text, event) => event.type === 'text_replace' ? event.text : event.type === 'text' ? text + event.text : text, '')
}

function message(text) {
  return { type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } }
}

test('failed attempts roll back immediately and successful tool steps survive', async () => {
  const events = []
  const agent = { session: { id: 'test-session' } }
  const harness = { async run(_, { onNotification }) {
    const frame = value => onNotification(textNotification({ agent, frame: value }))
    const attempt = (id, text, eventType) => {
      frame({ type: 'start', attemptId: id })
      frame({ type: 'chunk', attemptId: id, chunk: { type: 'text-delta', text } })
      assert.ok(visibleText(events).endsWith(text), 'live text must not wait for commit')
      frame({ type: 'end', attemptId: id, outcome: { kind: 'committed', eventType } })
    }
    attempt('1', 'Searching. ', 'assistant/message')
    attempt('2', 'FAILED-PARTIAL', 'assistant/attempt')
    assert.equal(visibleText(events), 'Searching. ')
    attempt('3', 'SUCCESS', 'assistant/message')
    return { sessionId: 'test-session', finalResponse: 'SUCCESS', events: [
      message('Searching. '), { type: 'assistant/attempt' }, message('SUCCESS'),
      { type: 'turn/end', data: { reason: { kind: 'completed' } } },
    ] }
  } }
  await streamComplete(harness, 'hello', 'test-session', e => events.push(e))
  assert.equal(visibleText(events), 'Searching. SUCCESS')
  assert.equal(events.filter(e => e.type === 'done').length, 1)
})

test('durable messages reconcile a missed attempt frame without retaining failed text', async () => {
  const events = []
  const harness = { async run(_, { onNotification }) {
    onNotification({ method: 'jianlian.text', params: { text: 'FAILED/SUCCESS' } })
    return { finalResponse: 'SUCCESS', events: [message('SUCCESS'), { type: 'turn/end', data: { reason: { kind: 'completed' } } }] }
  } }
  await streamComplete(harness, 'hello', 'test-session', e => events.push(e))
  assert.equal(visibleText(events), 'SUCCESS')
})

test('retry rollback in a continuation retains the previous token-limited turn', async () => {
  const events = []
  let calls = 0
  const harness = { async run(_, { onNotification }) {
    if (!calls++) return { finalResponse: 'A', events: [message('A'), { type: 'turn/end', data: { reason: { kind: 'max-tokens' } } }] }
    onNotification({ method: 'jianlian.text', params: { text: 'FAILED' } })
    return { finalResponse: 'B', events: [message('B'), { type: 'turn/end', data: { reason: { kind: 'completed' } } }] }
  } }
  await streamComplete(harness, 'hello', 'test-session', e => events.push(e))
  assert.equal(visibleText(events), 'AB')
})

function fakeHarness(turns) {
  let calls = 0
  return {
    get calls() { return calls },
    async run(prompt, options) {
      assert.equal(options.sessionId, 'test-session')
      const turn = turns[calls++]
      if (turn.stream) options.onNotification({ method: 'session.event', params: {
        event: { type: 'assistant/chunk', data: { chunk: { type: 'text-delta', text: turn.stream } } },
      } })
      return { sessionId: options.sessionId, finalResponse: turn.fallback || '',
        events: turn.reason ? [{ type: 'turn/end', data: { reason: { kind: turn.reason } } }] : [] }
    },
  }
}

test('completed response emits exactly one done and no duplicate text', async () => {
  const events = []
  await streamComplete(fakeHarness([{ stream: 'Complete.', fallback: 'Complete.', reason: 'completed' }]), 'hi', 'test-session', e => events.push(e))
  assert.deepEqual(events.map(e => e.type), ['text', 'done'])
})

test('a token-limited answer is continued in the same session before completion', async () => {
  const events = []
  const harness = fakeHarness([{ stream: 'A', reason: 'max-tokens' }, { stream: 'B.', reason: 'completed' }])
  await streamComplete(harness, 'hi', 'test-session', e => events.push(e))
  assert.equal(harness.calls, 2)
  assert.deepEqual(events.map(e => e.type), ['text', 'status', 'text', 'done'])
  assert.equal(events.filter(e => e.type === 'text').map(e => e.text).join(''), 'AB.')
})

for (const reason of ['max-tokens', 'error', 'aborted', 'interrupted', 'blocked', undefined]) {
  test(`incomplete ${reason} never becomes a success`, async () => {
    const events = []
    await assert.rejects(streamComplete(fakeHarness([{ stream: 'partial', reason }, { stream: 'partial', reason }]), 'hi', 'test-session', e => events.push(e)))
    assert.ok(!events.some(e => e.type === 'done'))
  })
}

test('committed-only text is supported; an empty success is rejected', async () => {
  const events = []
  await streamComplete(fakeHarness([{ fallback: 'OK', reason: 'completed' }]), 'hi', 'test-session', e => events.push(e))
  assert.equal(events[0].text, 'OK')
  await assert.rejects(streamComplete(fakeHarness([{ reason: 'completed' }]), 'hi', 'test-session', () => {}))
})
