import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createMinimaxProxy, minimaxStream, priorityRequest } from './minimax.mjs'

const input = { messages: [{ role: 'user', content: 'Hello' }], stream: true }
async function fixture(t, request) {
  const server = createServer(createMinimaxProxy({ token: 'internal', apiKey: 'upstream-secret', request }))
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return (body = input, options = {}) => fetch(`http://127.0.0.1:${server.address().port}`, {
    method: 'POST', body: JSON.stringify(body), headers: { Authorization: 'Bearer internal' }, ...options,
  })
}

test('model, priority tier, thinking and token budget cannot be overridden', () => {
  const result = priorityRequest({ ...input, model: 'other', service_tier: 'standard', thinking: { type: 'enabled' }, max_tokens: 999999, reasoning_effort: 'off' })
  assert.equal(result.model, 'MiniMax-M3')
  assert.equal(result.service_tier, 'priority')
  assert.deepEqual(result.thinking, { type: 'disabled' })
  assert.equal(result.max_completion_tokens, 4096)
  assert.equal(result.max_tokens, undefined)
  assert.equal(result.reasoning_effort, undefined)
})

test('private proxy forwards SSE unchanged and authenticates upstream separately', async t => {
  const sse = 'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
  const send = await fixture(t, async (url, init) => {
    assert.equal(url, 'https://api.minimaxi.com/v1/chat/completions')
    assert.equal(init.headers.Authorization, 'Bearer upstream-secret')
    assert.equal(JSON.parse(init.body).service_tier, 'priority')
    return new Response(sse, { headers: { 'content-type': 'text/event-stream' } })
  })
  const result = await send()
  assert.equal(result.status, 200)
  assert.equal(await result.text(), sse)
})

test('MiniMax terminal usage frames become an OpenAI completion, never a truncated success', async () => {
  const finish = 'data: {"choices":[{"finish_reason":"stop","delta":{}}],"service_tier":"priority"}\n\n'
  const usage = 'data: {"choices":[],"usage":{"completion_tokens":1},"base_resp":{"status_code":0}}\n\n'
  const collect = async text => { let output = ''; for await (const chunk of minimaxStream(new Response(text).body)) output += chunk; return output }
  assert.equal(await collect(finish + usage), finish + usage + 'data: [DONE]\n\n')
  await assert.rejects(collect('data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n'))
  await assert.rejects(collect(finish + 'data: {"base_resp":{"status_code":1008}}\n\n'))
  await assert.rejects(collect('data: {"service_tier":"standard","choices":[{"finish_reason":"stop"}]}\n\n'))
  await assert.rejects(collect('data: [DONE]\n\n'))
})

test('unauthorized and malformed requests never reach MiniMax', async t => {
  let called = false
  const send = await fixture(t, async () => { called = true; return new Response('') })
  assert.equal((await send(input, { headers: {} })).status, 401)
  assert.equal((await send({})).status, 400)
  assert.equal(called, false)
})

test('upstream error bodies and secrets are not returned', async t => {
  const send = await fixture(t, async () => new Response('secret detail', { status: 401 }))
  const response = await send()
  assert.equal(response.status, 502)
  assert.equal((await response.text()).includes('secret'), false)
})

test('disconnect cancels upstream generation', async t => {
  let onStart, onAbort
  const started = new Promise(resolve => { onStart = resolve })
  const aborted = new Promise(resolve => { onAbort = resolve })
  const send = await fixture(t, async (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => { onAbort(); reject(new Error('aborted')) }, { once: true })
    onStart()
  }))
  const controller = new AbortController()
  const pending = send(input, { signal: controller.signal })
  const rejected = assert.rejects(pending)
  await started; controller.abort(); await rejected
  await Promise.race([aborted, new Promise((_resolve, reject) => setTimeout(() => reject(new Error('not cancelled')), 1000).unref())])
})
