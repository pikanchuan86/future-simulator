import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { runOwned, startRuntime } from './owned-run.mjs'
import { createUpstreamProxy } from './upstream-proxy.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(process.env.JIANLIAN_REPO || resolve(here, '../..'))
const harnessVersion = JSON.parse(readFileSync(join(here, 'node_modules/@deepseek-ai/dsh-sdk-client/package.json'), 'utf8')).version
const chassisDir = join(repo, 'services/chassis')
const agentDir = join(repo, 'services/agent')
const home = process.env.HERMES_HOME || join(process.env.HOME || '', '.hermes')

function loadEnvFile(path) {
  try {
    for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const idx = line.indexOf('=')
      const key = line.slice(0, idx).trim()
      if (key && process.env[key] === undefined) {
        process.env[key] = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')
      }
    }
  } catch { /* Env may be injected directly. */ }
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1_000_000) throw new Error('request too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

loadEnvFile(join(home, '.env'))
loadEnvFile(join(repo, 'apps/web/.env.local'))

const python = process.env.JIANLIAN_PYTHON || join(process.env.HOME || '', '.jianlian/chassis-venv/bin/python')
let token = process.env.HARNESS_TOKEN || process.env.HERMES_WRAPPER_TOKEN || process.env.HERMES_TOKEN || ''
if (!token) {
  try { token = readFileSync(join(home, 'wrapper.token'), 'utf8').trim() } catch { token = '' }
}

const port = Number(process.env.HARNESS_PORT || 8791)
const model = process.env.HARNESS_MODEL || process.env.CHASSIS_LOCAL_MODEL || 'local-qwen'
const modelBase = process.env.HARNESS_MODEL_BASE || process.env.CHASSIS_LOCAL_BASE || 'http://127.0.0.1:8799/v1'
const modelKey = process.env.HARNESS_MODEL_KEY || process.env.CHASSIS_LOCAL_KEY || 'local-mlx'
const maxTokens = Number(process.env.HARNESS_MAX_TOKENS || 4096)
const requestTimeoutMs = Number(process.env.HARNESS_REQUEST_TIMEOUT_MS || 150000)
const modelToken = randomBytes(32).toString('hex')
const upstreamProxy = createUpstreamProxy({ targetBase: modelBase, apiKey: modelKey, token: modelToken, port, timeoutMs: requestTimeoutMs })

let soul = ''
try { soul = readFileSync(process.env.CHASSIS_SOUL || join(agentDir, 'SOUL.md'), 'utf8').trim() } catch { /* optional */ }
const toolRules = `

【工具使用规则】
- 涉及实时或可变事实，先用 mcp__web__web_search 核实；需要原文时使用 mcp__web__web_fetch。
- 所有工具均为只读材料来源。工具失败就说明暂不可得，禁止编造。
- 消化工具结果后再回答，不要把原始返回整段倾倒给用户。`

const runtimeEnv = {
  ...process.env,
  JIANLIAN_MODEL_BASE: modelBase,
  JIANLIAN_MODEL_KEY: modelKey,
  JIANLIAN_MODEL: model,
  DSH_TELEMETRY_DISABLED: '1',
  DSH_SYSTEM_PROMPT: `${soul}${toolRules}`.trim(),
  DSH_SESSION_ROOT: process.env.DSH_SESSION_ROOT || join(process.env.HOME || '', '.jianlian/harness-v02/sessions'),
  DSH_MAX_TOKENS: String(maxTokens),
  DSH_CONTEXT_WINDOW: process.env.HARNESS_CONTEXT_WINDOW || '32768',
  JIANLIAN_PYTHON: python,
  JIANLIAN_WEB_MCP: join(chassisDir, 'mcp_server.py'),
  JIANLIAN_CHASSIS_DIR: chassisDir,
}

const createRuntime = (runTrace = null) => new DeepSeekHarness({
  profile: 'sdk-minimal',
  patches: [join(here, 'cordis-sdk.yml')],
  dshHome: process.env.JIANLIAN_DSH_HOME || join(process.env.HOME || '', '.jianlian/harness-v02'),
  processCwd: here,
  env: runTrace ? { ...runtimeEnv, JIANLIAN_MODEL_BASE: runTrace.baseUrl, JIANLIAN_MODEL_KEY: modelToken } : runtimeEnv,
  initializeTimeoutMs: 15000,
  requestTimeoutMs,
  shutdownTimeoutMs: 1000,
  disposeEofGraceMs: 500,
  disposeGraceMs: 1000,
  cwd: chassisDir,
  provider: 'jianlian-model',
  model,
  maxTokens,
})

let ready = false
let startupError = ''
const probe = createRuntime()
const activeRuns = new Set()
startRuntime(probe).then(async () => {
  await probe.close()
  ready = true
}).catch(error => {
  startupError = String(error?.message || error)
  console.error('DeepSeek Harness startup failed:', error)
})

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}
const ndjson = (res, event) => { if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`) }

const server = createServer(async (req, res) => {
  if (await upstreamProxy.handle(req, res)) return
  if (req.url === '/health' && req.method === 'GET') {
    let modelReady = false
    try {
      const upstream = await fetch(`${modelBase}/models`, {
        headers: { Authorization: `Bearer ${modelKey}` }, signal: AbortSignal.timeout(2500),
      })
      modelReady = upstream.ok
      await upstream.body?.cancel()
    } catch { /* Dependency unavailable. */ }
    return json(res, ready && modelReady ? 200 : 503, {
      ok: ready && modelReady,
      modelReady,
      activeRuns: activeRuns.size,
      engine: 'deepseek-harness',
      version: harnessVersion,
      provider: 'local-qwen',
      model,
      maxTokens,
      error: startupError || undefined,
    })
  }
  if (req.url !== '/run' || req.method !== 'POST') return json(res, 404, { error: 'not found' })
  if (!token || req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { error: 'unauthorized' })
  if (!ready) return json(res, 503, { error: startupError || 'harness is starting' })

  let body
  try { body = await readJson(req) } catch (error) { return json(res, 400, { error: String(error?.message || error) }) }
  const prompt = String(body.prompt || '').trim()
  const sessionId = String(body.sessionId || '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 120)
  if (!prompt || !sessionId) return json(res, 400, { error: 'prompt and sessionId are required' })

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })
  const controller = new AbortController()
  const disconnected = () => controller.abort()
  res.on('close', disconnected)
  activeRuns.add(controller)
  const runTrace = upstreamProxy.beginRun()
  const emitWithTrace = event => ndjson(res, event?.type === 'done'
    ? { ...event, meta: { ...(event.meta || {}), ...runTrace.summary() } }
    : event)
  const deadline = setTimeout(disconnected, requestTimeoutMs)
  try {
    await runOwned(() => createRuntime(runTrace), prompt, sessionId, emitWithTrace, controller.signal)
  } catch (error) {
    ndjson(res, { type: 'error', text: String(error?.message || error).slice(0, 500), meta: runTrace.summary() })
  } finally {
    runTrace.dispose()
    clearTimeout(deadline)
    res.off('close', disconnected)
    activeRuns.delete(controller)
    res.end()
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Jianlian DeepSeek Harness bridge listening on 127.0.0.1:${port}`)
})

async function shutdown() {
  server.close()
  for (const controller of activeRuns) controller.abort()
  await probe.close()
  const deadline = Date.now() + 2500
  while (activeRuns.size && Date.now() < deadline) await new Promise(r => setTimeout(r, 50))
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
