import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { runOwned, startRuntime } from './owned-run.mjs'
import { createMinimaxProxy, MINIMAX_BASE, MINIMAX_MODEL, readJson } from './minimax.mjs'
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
      const index = line.indexOf('=')
      const key = line.slice(0, index).trim()
      const value = line.slice(index + 1).trim().replace(/^['\"]|['\"]$/g, '')
      if (key && process.env[key] === undefined) process.env[key] = value
    }
  } catch {
    // The deployment may inject every variable directly.
  }
}

loadEnvFile(join(home, '.env'))
loadEnvFile(join(repo, 'apps/web/.env.local'))
const python = process.env.JIANLIAN_PYTHON || join(process.env.HOME || '', '.jianlian/chassis-venv/bin/python')
const node = process.env.CHASSIS_NODE || process.execPath
let token = process.env.HARNESS_TOKEN || process.env.HERMES_WRAPPER_TOKEN || process.env.HERMES_TOKEN || ''
if (!token) {
  try {
    token = readFileSync(join(home, 'wrapper.token'), 'utf8').trim()
  } catch {
    token = ''
  }
}
const port = Number(process.env.HARNESS_PORT || 8791)
const minimax = process.env.HARNESS_PROVIDER === 'minimax'
const model = minimax ? MINIMAX_MODEL : process.env.HARNESS_MODEL || process.env.CHASSIS_LOCAL_MODEL || 'local-qwen'
const modelBase = minimax ? MINIMAX_BASE : process.env.HARNESS_MODEL_BASE || process.env.CHASSIS_LOCAL_BASE || 'http://127.0.0.1:8799/v1'
const modelKey = minimax ? process.env.MINIMAX_CN_API_KEY || process.env.MINIMAX_API_KEY || '' : process.env.HARNESS_MODEL_KEY || process.env.CHASSIS_LOCAL_KEY || 'local-mlx'
const modelToken = randomBytes(32).toString('hex')
const minimaxProxy = createMinimaxProxy({ token: modelToken, apiKey: modelKey, maxTokens: Number(process.env.HARNESS_MAX_TOKENS || 4096) })
const upstreamProxy = createUpstreamProxy({
  targetBase: modelBase,
  apiKey: modelKey,
  token: modelToken,
  port,
  timeoutMs: Number(process.env.HARNESS_REQUEST_TIMEOUT_MS || 150000),
})

function readSoul() {
  const path = process.env.CHASSIS_SOUL || join(agentDir, 'SOUL.md')
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}

const toolRules = `

【工具使用规则】
- 涉及实时或可变事实，先用 mcp__web__web_search 核实；需要原文时使用 mcp__web__web_fetch。
- 只有命盘问题才调用 mcp__ziwei__ 下的工具；只有股票研究才调用 mcp__longbridge__ 下的工具。
- 所有工具均为只读材料来源。工具失败就说明暂不可得，禁止编造。
- 消化工具结果后再回答，不要把原始返回整段倾倒给用户。`

const runtimeEnv = {
  ...process.env,
  JIANLIAN_MODEL_BASE: minimax ? `http://127.0.0.1:${port}/model/v1` : modelBase,
  JIANLIAN_MODEL_KEY: minimax ? modelToken : modelKey,
  JIANLIAN_MODEL: model,
  DSH_TELEMETRY_DISABLED: '1',
  DSH_SYSTEM_PROMPT: `${readSoul()}${toolRules}`.trim(),
  DSH_SESSION_ROOT: process.env.DSH_SESSION_ROOT || join(process.env.HOME || '', '.jianlian/harness-v02/sessions'),
  DSH_MAX_TOKENS: process.env.HARNESS_MAX_TOKENS || '4096',
  DSH_CONTEXT_WINDOW: process.env.HARNESS_CONTEXT_WINDOW || '32768',
  JIANLIAN_PYTHON: python,
  JIANLIAN_NODE: node,
  JIANLIAN_WEB_MCP: join(chassisDir, 'mcp_server.py'),
  JIANLIAN_CHASSIS_DIR: chassisDir,
  JIANLIAN_MCP_ZIWEI: process.env.CHASSIS_MCP_ZIWEI || join(repo, 'services/agent/mcp/ziwei/server.js'),
  JIANLIAN_MCP_LONGBRIDGE: process.env.CHASSIS_MCP_LONGBRIDGE || join(repo, 'services/agent/mcp/longbridge/server.js'),
  JIANLIAN_LONGBRIDGE_CLI: process.env.LONGBRIDGE_CLI || join(process.env.HOME || '', '.local/bin/longbridge'),
}

const createRuntime = (runTrace = null) => new DeepSeekHarness({
  profile: 'sdk-minimal',
  patches: [join(here, 'cordis-sdk.yml')],
  dshHome: process.env.JIANLIAN_DSH_HOME || join(process.env.HOME || '', '.jianlian/harness-v02'),
  processCwd: here,
  env: runTrace ? { ...runtimeEnv, JIANLIAN_MODEL_BASE: runTrace.baseUrl, JIANLIAN_MODEL_KEY: modelToken } : runtimeEnv,
  initializeTimeoutMs: 15000,
  requestTimeoutMs: Number(process.env.HARNESS_REQUEST_TIMEOUT_MS || 150000),
  shutdownTimeoutMs: 1000,
  disposeEofGraceMs: 500,
  disposeGraceMs: 1000,
  cwd: chassisDir,
  provider: 'jianlian-model',
  model,
  maxTokens: Number(process.env.HARNESS_MAX_TOKENS || 4096),
})

let ready = false
let startupError = ''
const probe = createRuntime()
const activeRuns = new Set()
startRuntime(probe).then(async () => {
  await probe.close()
  ready = true
}).catch((error) => {
  startupError = String(error?.message || error)
  console.error('DeepSeek Harness startup failed:', error)
})

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function ndjson(res, event) {
  if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`)
}

const server = createServer(async (req, res) => {
  if (minimax && req.url === '/model/v1/chat/completions' && req.method === 'POST') return minimaxProxy(req, res)
  if (!minimax && await upstreamProxy.handle(req, res)) return
  if (req.url === '/health' && req.method === 'GET') {
    let modelReady = false
    try {
      const upstream = await fetch(`${modelBase}/models`, {
        headers: { Authorization: `Bearer ${modelKey}` }, signal: AbortSignal.timeout(2500),
      })
      modelReady = upstream.ok
      await upstream.body?.cancel()
    } catch { /* Dependency is unavailable. */ }
    return json(res, ready && modelReady ? 200 : 503, {
      ok: ready && modelReady,
      modelReady,
      activeRuns: activeRuns.size,
      engine: 'deepseek-harness',
      version: harnessVersion,
      provider: minimax ? 'minimax' : 'local-qwen',
      model,
      serviceTier: minimax ? 'priority' : undefined,
      maxTokens: Number(process.env.HARNESS_MAX_TOKENS || 4096),
      error: startupError || undefined,
    })
  }
  if (req.url !== '/run' || req.method !== 'POST') return json(res, 404, { error: 'not found' })
  if (!token || req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { error: 'unauthorized' })
  if (!ready) return json(res, 503, { error: startupError || 'harness is starting' })

  let body
  try {
    body = await readJson(req)
  } catch (error) {
    return json(res, 400, { error: String(error?.message || error) })
  }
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
  const runTrace = minimax ? null : upstreamProxy.beginRun()
  const emitWithTrace = event => {
    if (runTrace && event?.type === 'done') {
      ndjson(res, { ...event, meta: { ...(event.meta || {}), ...runTrace.summary() } })
      return
    }
    ndjson(res, event)
  }
  const deadline = setTimeout(disconnected, Number(process.env.HARNESS_REQUEST_TIMEOUT_MS || 150000))
  try {
    await runOwned(() => createRuntime(runTrace), prompt, sessionId, emitWithTrace, controller.signal)
  } catch (error) {
    const meta = runTrace ? runTrace.summary() : undefined
    ndjson(res, { type: 'error', text: String(error?.message || error).slice(0, 500), ...(meta ? { meta } : {}) })
  } finally {
    runTrace?.dispose()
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
  while (activeRuns.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
  process.exit(0)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
