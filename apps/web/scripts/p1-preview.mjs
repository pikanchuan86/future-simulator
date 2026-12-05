// Isolated regression fixture: all chat and database traffic stays on loopback.
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = 3018
Object.assign(process.env, {
  NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${port}/fixture-supabase`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture-only', SUPABASE_SERVICE_ROLE_KEY: '',
  HERMES_URL: `http://127.0.0.1:${port}/__upstream`, HERMES_TOKEN: 'fixture-only',
  HERMES_PROTOCOL: 'v2', JEV_ENABLED: 'false', PRODUCT_EVENTS_STORAGE: 'none',
})
const { default: next } = await import('next')
const app = next({ dev: true, dir, port, hostname: '127.0.0.1', webpack: true })
await app.prepare()
const handle = app.getRequestHandler()
const state = { failMessages: false, failMetadata: false, chats: 0, writes: 0, mode: 'normal', rows: {}, requests: [] }
async function body(req) {
  let data = ''
  for await (const chunk of req) data += chunk
  return data ? JSON.parse(data) : {}
}
function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(value))
}
function owner(req) {
  try { return JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1], 'base64url')).sub }
  catch { return '11111111-1111-4111-8111-111111111111' }
}
const header = { headline: 'AI将逐步改变岗位结构', credibility: '中等', horizon: '未来三年',
  paths: [{ name: '渐进采用', prob: '中', summary: '先改变任务，再改变岗位' }], sources: [] }
const report = '#### 可能路径\n旧路径\n##### 未来路径\n重复旧路径\n#### 观察信号\n观察招聘需求变化。\n#### 失效条件\n若采用速度显著下降，应重新评估。'
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    if (url.pathname === '/__fixture') {
      if (req.method === 'POST') Object.assign(state, await body(req))
      return json(res, state)
    }
    if (url.pathname === '/api/events') return json(res, {}, 202)
    if (url.pathname.startsWith('/fixture-supabase/auth/v1/')) {
      if (url.pathname.endsWith('/logout')) { res.writeHead(204); return res.end() }
      return json(res, { id: owner(req), email: 'verification@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} })
    }
    if (url.pathname.startsWith('/fixture-supabase/rest/v1/')) {
      const table = url.pathname.split('/').at(-1)
      state.rows[table] ||= []
      const rows = state.rows[table]
      if (req.method === 'POST') {
        state.writes++
        const payload = await body(req)
        if (table === 'messages' && state.failMessages) return json(res, { code: 'fixture-error', message: 'Simulated save failure' }, 503)
        for (const row of Array.isArray(payload) ? payload : [payload]) {
          if (!rows.some(existing => existing.id === row.id)) rows.push({ created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...row })
        }
        return json(res, null, 201)
      }
      if (req.method === 'PATCH') {
        if (state.failMetadata) return json(res, { message: 'Simulated metadata failure' }, 503)
        const patch = await body(req)
        rows.filter(row => row.id === url.searchParams.get('id')?.slice(3)).forEach(row => Object.assign(row, patch))
        return json(res, null)
      }
      let selected = rows.filter(row => row.user_id === owner(req))
      for (const [key, value] of url.searchParams) if (value.startsWith('eq.')) selected = selected.filter(row => row[key] === value.slice(3))
      if (req.method === 'DELETE') {
        state.rows[table] = rows.filter(row => !selected.includes(row))
        if (table === 'conversations') state.rows.messages = (state.rows.messages || []).filter(m => !selected.some(c => c.id === m.conversation_id))
        return json(res, null)
      }
      for (const order of (url.searchParams.get('order') || '').split(',').reverse()) {
        const [key, direction] = order.split('.')
        if (key) selected.sort((a, b) => String(a[key] || '').localeCompare(String(b[key] || '')) * (direction === 'desc' ? -1 : 1))
      }
      const start = Number(url.searchParams.get('offset') || 0)
      const limit = Number(url.searchParams.get('limit') || selected.length)
      return json(res, selected.slice(start, start + limit))
    }
    if (url.pathname === '/__upstream/runs') {
      const run = await body(req)
      state.chats++
      state.requests.push(run)
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' })
      const emit = event => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n') }
      const future = run.intent === 'future'
      emit({ type: 'text', text: 'FAILED-PARTIAL：这段失败残稿应被撤回。' })
      setTimeout(() => {
        emit({ type: 'text_replace', text: '' })
        const text = state.mode === 'error-example' ? '日志中的错误示例：\n```text\n[ERROR] Connection timed out\n```\n说明：这是网络超时日志，回答正常完成。' : '已完成的回答：这是成功尝试的正文。'
        const body = report + (state.mode === 'sources' ? '\n\n[未检索材料](https://unverified.example/claim)\n[已检索材料](https://verified.example/study)' : '')
        emit({ type: 'text', text: future ? '```future\n' + JSON.stringify(header) + '\n```\n\n' + body : text })
        if (future) emit({ type: 'result', data: { ...header, sources: state.mode === 'sources' ? [{ title: '已检索材料', url: 'https://verified.example/study' }] : [] }, text: '' })
        if (state.mode !== 'hold') { emit({ type: 'done', text: '' }); res.end() }
      }, 250)
      return
    }
    await handle(req, res)
  } catch (error) {
    console.error(error)
    if (!res.headersSent) json(res, { error: 'fixture error' }, 500)
    else res.end()
  }
})
server.listen(port, '127.0.0.1', () => console.log(`Isolated Jianlian fixture: http://127.0.0.1:${port}`))
