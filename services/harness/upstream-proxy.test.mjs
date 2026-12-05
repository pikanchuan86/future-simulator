import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createUpstreamProxy } from './upstream-proxy.mjs'

async function withServer(handler, fn) {
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    await fn(port)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

test('upstream proxy streams responses and captures shim provider, model and fallback', async () => {
  const proxyRef = {}
  const fakeFetch = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:8799/v1/chat/completions')
    assert.equal(init.headers.Authorization, 'Bearer shim-key')
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n'))
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
        controller.close()
      },
    })
    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream',
        'x-shim-provider': 'sensenova',
        'x-shim-model': 'sensenova-6.8-flash-lite',
        'x-shim-fallback': 'true',
      },
    })
  }

  await withServer(async (req, res) => {
    const handled = await proxyRef.proxy.handle(req, res)
    if (!handled) {
      res.writeHead(404)
      res.end()
    }
  }, async port => {
    proxyRef.proxy = createUpstreamProxy({
      targetBase: 'http://127.0.0.1:8799/v1',
      apiKey: 'shim-key',
      token: 'run-secret',
      port,
      request: fakeFetch,
    })

    const run = proxyRef.proxy.beginRun()
    const res = await fetch(`${run.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: 'Bearer run-secret', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'nvidia/nemotron-3.5-lightning:free', messages: [{ role: 'user', content: 'hi' }], stream: true }),
    })
    assert.equal(res.status, 200)
    const text = await res.text()
    assert.match(text, /\[DONE\]/)

    const summary = run.summary()
    assert.equal(summary.llmCalls, 1)
    assert.equal(summary.upstreamProvider, 'sensenova')
    assert.equal(summary.upstreamModel, 'sensenova-6.8-flash-lite')
    assert.equal(summary.fallbackUsed, true)
    assert.ok(summary.llmMs >= 0)

    run.dispose()
    const afterDispose = await fetch(`${run.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: 'Bearer run-secret', 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(afterDispose.status, 404)
  })
})

test('upstream proxy rejects unauthorized callers', async () => {
  const proxyRef = {}
  await withServer(async (req, res) => {
    const handled = await proxyRef.proxy.handle(req, res)
    if (!handled) {
      res.writeHead(404)
      res.end()
    }
  }, async port => {
    proxyRef.proxy = createUpstreamProxy({
      targetBase: 'http://127.0.0.1:8799/v1',
      apiKey: 'shim-key',
      token: 'run-secret',
      port,
    })
    const run = proxyRef.proxy.beginRun()
    const res = await fetch(`${run.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong' },
      body: '{}',
    })
    assert.equal(res.status, 401)
    run.dispose()
  })
})
