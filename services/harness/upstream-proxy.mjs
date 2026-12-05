import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const ROUTE_RE = /^\/upstream\/([a-f0-9]{32})\/v1(\/(?:chat\/completions|models))$/
const MAX_BODY_BYTES = 4_000_000

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('request too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * Per-run localhost pass-through to the configured model shim.
 * Preserves streaming while capturing x-shim-provider / x-shim-model /
 * x-shim-fallback headers and per-call LLM duration for run logging.
 */
export function createUpstreamProxy({
  targetBase,
  apiKey,
  token,
  port,
  timeoutMs = 150000,
  request = fetch,
}) {
  const base = String(targetBase || '').replace(/\/$/, '')
  const runs = new Map()

  function beginRun() {
    const id = randomBytes(16).toString('hex')
    const stats = {
      llmCalls: 0,
      llmMs: 0,
      upstreamProvider: null,
      upstreamModel: null,
      fallbackUsed: false,
    }
    runs.set(id, stats)
    return {
      id,
      baseUrl: `http://127.0.0.1:${port}/upstream/${id}/v1`,
      summary() {
        const out = { llmCalls: stats.llmCalls, llmMs: stats.llmMs }
        if (stats.upstreamProvider) out.upstreamProvider = stats.upstreamProvider
        if (stats.upstreamModel) out.upstreamModel = stats.upstreamModel
        if (stats.llmCalls > 0) out.fallbackUsed = stats.fallbackUsed
        return out
      },
      dispose() {
        runs.delete(id)
      },
    }
  }

  async function handle(req, res) {
    const pathname = (req.url || '').split('?', 1)[0]
    const match = ROUTE_RE.exec(pathname)
    if (!match) return false

    const reply = (status, message) => {
      if (res.destroyed || res.headersSent) return
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message } }))
    }

    if (!token || req.headers.authorization !== `Bearer ${token}`) {
      reply(401, 'unauthorized')
      return true
    }

    const [, runId, suffix] = match
    const stats = runs.get(runId)
    if (!stats) {
      reply(404, 'unknown run')
      return true
    }

    let body
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      try {
        body = await readBody(req)
      } catch {
        reply(413, 'request too large')
        return true
      }
    }

    const controller = new AbortController()
    const disconnected = () => controller.abort()
    res.once('close', disconnected)
    if (res.destroyed) controller.abort()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)])
    const started = Date.now()
    const isChat = suffix === '/chat/completions'

    try {
      const headers = { Authorization: `Bearer ${apiKey}` }
      if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type']
      const upstream = await request(`${base}${suffix}`, {
        method: req.method,
        signal,
        redirect: 'error',
        headers,
        body,
      })

      if (isChat) {
        stats.llmCalls += 1
        const provider = upstream.headers.get('x-shim-provider')
        const model = upstream.headers.get('x-shim-model')
        const fallback = upstream.headers.get('x-shim-fallback')
        if (provider) stats.upstreamProvider = provider
        if (model) stats.upstreamModel = model
        if (fallback === 'true') stats.fallbackUsed = true
      }

      const outHeaders = {
        'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      }
      res.writeHead(upstream.status, outHeaders)
      if (!upstream.body) {
        res.end()
      } else {
        await pipeline(Readable.fromWeb(upstream.body), res, { signal })
      }
    } catch {
      if (res.headersSent) res.destroy()
      else reply(502, 'model upstream unavailable')
    } finally {
      if (isChat) stats.llmMs += Date.now() - started
      res.off('close', disconnected)
    }
    return true
  }

  return { beginRun, handle }
}
