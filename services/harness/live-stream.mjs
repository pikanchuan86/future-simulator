export const name = 'jianlian-live-stream'
export const inject = ['agents']

export function textNotification({ agent, frame }) {
  const sessionId = String(agent.session.id)
  if (frame.type === 'start' || frame.type === 'end') {
    return {
      jsonrpc: '2.0',
      method: 'jianlian.attempt',
      params: { sessionId, type: frame.type, attemptId: frame.attemptId, outcome: frame.outcome },
    }
  }
  if (frame.type !== 'chunk' || frame.chunk?.type !== 'text-delta' || !frame.chunk.text) return
  return {
    jsonrpc: '2.0',
    method: 'jianlian.text',
    params: { sessionId, attemptId: frame.attemptId, text: frame.chunk.text },
  }
}

export function apply(ctx) {
  // SDK 0.2 forwards durable messages, but live deltas use a separate event.
  ctx.on('agent/assistant-stream', payload => {
    const notification = textNotification(payload)
    if (notification) process.stdout.write(`${JSON.stringify(notification)}\n`)
  })
}
