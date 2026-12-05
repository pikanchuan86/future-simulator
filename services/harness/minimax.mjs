import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { EventSourceParserStream } from 'eventsource-parser/stream'

export const MINIMAX_MODEL = 'MiniMax-M3'
export const MINIMAX_BASE = 'https://api.minimaxi.com/v1'

export async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1_000_000) throw new Error('request too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

export function priorityRequest(body, maxTokens = 4096) {
  if (!body || !Array.isArray(body.messages) || !body.messages.length) throw new Error('messages are required')
  const requested = body.max_completion_tokens ?? body.max_tokens ?? maxTokens
  const result = {
    ...body,
    model: MINIMAX_MODEL,
    service_tier: 'priority',
    thinking: { type: 'disabled' },
    reasoning_split: true,
    max_completion_tokens: Number.isFinite(requested) ? Math.max(1, Math.min(maxTokens, Math.floor(requested))) : maxTokens,
  }
  delete result.max_tokens
  delete result.reasoning_effort
  return result
}

export async function* minimaxStream(stream) {
  let finish, tier
  const events = stream.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())
  for await (const { data } of events) {
    if (data === '[DONE]') {
      if (!finish) throw new Error('model stream missing finish reason')
      yield 'data: [DONE]\n\n'
      return
    }
    const chunk = JSON.parse(data)
    if (chunk.error || (chunk.base_resp?.status_code && chunk.base_resp.status_code !== 0)) throw new Error('model stream reported failure')
    if (chunk.service_tier) {
      if (chunk.service_tier !== 'priority') throw new Error('model priority tier was not honored')
      tier = chunk.service_tier
    }
    for (const choice of chunk.choices || []) if (choice.finish_reason) finish = choice.finish_reason
    yield `data: ${data}\n\n`
  }
  // MiniMax ends after its usage frame without OpenAI's [DONE] sentinel.
  // Only a verified terminal finish may be translated to a completed stream.
  if (!finish) throw new Error('model stream ended before completion')
  console.info('[minimax-complete]', JSON.stringify({ model: MINIMAX_MODEL, serviceTier: tier, finishReason: finish }))
  yield 'data: [DONE]\n\n'
}

// The SDK does not support service_tier. Keep this adapter private to its child
// runtimes and pin the upstream, credentials and tier on the server side.
export function createMinimaxProxy({ token, apiKey, maxTokens = 4096, timeoutMs = 150000, request = fetch }) {
  return async (req, res) => {
    const reply = (status, message) => {
      if (res.destroyed || res.headersSent) return
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message } }))
    }
    if (!token || req.headers.authorization !== `Bearer ${token}`) return reply(401, 'unauthorized')
    if (!apiKey) return reply(503, 'model credentials unavailable')
    let body
    try { body = priorityRequest(await readJson(req), maxTokens) }
    catch { return reply(400, 'invalid model request') }
    const controller = new AbortController()
    const disconnected = () => controller.abort()
    res.once('close', disconnected)
    if (res.destroyed) controller.abort()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)])
    try {
      const upstream = await request(`${MINIMAX_BASE}/chat/completions`, {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel()
        return reply(upstream.status === 429 ? 429 : 502, `model upstream HTTP ${upstream.status}`)
      }
      res.writeHead(200, {
        'Content-Type': upstream.headers.get('content-type') || 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
      })
      const bodyStream = body.stream ? Readable.from(minimaxStream(upstream.body)) : Readable.fromWeb(upstream.body)
      await pipeline(bodyStream, res, { signal })
    } catch {
      if (res.headersSent) res.destroy()
      else reply(502, 'model upstream unavailable')
    } finally { res.off('close', disconnected) }
  }
}
