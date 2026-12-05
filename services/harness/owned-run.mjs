import { streamComplete } from './completion.mjs'
import { RequestTimeoutError } from '@deepseek-ai/dsh-sdk-client'

export async function startRuntime(runtime, signal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted()
    try {
      await runtime.start()
      return
    } catch (error) {
      signal?.throwIfAborted()
      // SDK 0.2 reaps the failed child before a retry; cleanup failures are AggregateErrors.
      if (!(error instanceof RequestTimeoutError) || attempt === 1) throw error
      console.warn('[harness-initialize-retry] retrying once before prompt submission')
    }
  }
}

// The SDK has no per-turn cancellation. Each HTTP run owns only its own runtime.
export async function runOwned(createRuntime, prompt, sessionId, emit, signal) {
  const runtime = createRuntime()
  let closing
  const close = () => closing ??= runtime.close()
  const abort = () => { void close().catch(() => {}) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    await startRuntime(runtime, signal)
    signal.throwIfAborted()
    await streamComplete(runtime, prompt, sessionId, event => {
      if (!signal.aborted) emit(event)
    })
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', abort)
    await close()
  }
}
