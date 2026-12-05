export function turnReason(result) {
  return result.events?.findLast(event => event.type === 'turn/end')?.data?.reason?.kind
}

export async function streamComplete(harness, prompt, sessionId, emit) {
  let allText = ''
  let nextPrompt = prompt
  for (let attempt = 0; attempt < 2; attempt++) {
    let streamed = ''
    let activeAttempt
    let liveFrames = false
    const replace = text => {
      if (streamed === text) return
      streamed = text
      emit({ type: 'text_replace', text: allText + streamed })
    }
    const result = await harness.run(nextPrompt, {
      sessionId,
      onNotification(notification) {
        if (notification.params?.sessionId && notification.params.sessionId !== sessionId) return
        if (notification.method === 'jianlian.attempt') {
          liveFrames = true
          const { type, attemptId, outcome } = notification.params
          if (type === 'start') {
            if (activeAttempt) replace(streamed.slice(0, activeAttempt.start))
            activeAttempt = { id: attemptId, start: streamed.length }
          } else if (type === 'end' && activeAttempt?.id === attemptId) {
            if (outcome?.kind !== 'committed' || outcome.eventType !== 'assistant/message') {
              replace(streamed.slice(0, activeAttempt.start))
            }
            activeAttempt = undefined
          }
          return
        }
        if (notification.method === 'jianlian.text') {
          liveFrames = true
          const { attemptId } = notification.params
          if (attemptId && activeAttempt?.id !== attemptId) return
          const text = notification.params?.text
          if (typeof text === 'string' && text) {
            streamed += text
            emit({ type: 'text', text })
          }
          return
        }
        if (notification.method !== 'session.event') return
        const event = notification.params?.event
        if (event?.type === 'assistant/chunk' && !liveFrames) {
          const chunk = event.data?.chunk
          if (chunk?.type === 'text-delta' && chunk.text) {
            streamed += chunk.text
            emit({ type: 'text', text: chunk.text })
          }
        } else if (event?.type === 'tool/call') {
          emit({ type: 'tool', name: String(event.data?.name || '') })
        }
      },
    })
    // Durable successful messages are authoritative, including tool steps.
    const committed = result.events?.filter(event => event.type === 'assistant/message') || []
    const finalText = committed.length
      ? committed.map(event => (event.data?.message?.content || [])
        .filter(block => block.type === 'text').map(block => block.text).join('')).join('')
      : result.finalResponse
    if (typeof finalText === 'string' && (committed.length || finalText)) {
      if (!streamed) {
        streamed = finalText
        if (finalText) emit({ type: 'text', text: finalText })
      } else {
        replace(finalText)
      }
    } else if (activeAttempt) {
      replace(streamed.slice(0, activeAttempt.start))
    }
    allText += streamed
    const reason = turnReason(result)
    if (reason === 'completed') {
      if (!allText.trim()) throw new Error('DeepSeek Harness returned empty output')
      emit({ type: 'done', text: '', meta: { sessionId: result.sessionId, finishReason: reason } })
      return
    }
    if (reason !== 'max-tokens' || attempt === 1) {
      throw new Error(`DeepSeek Harness incomplete output: ${reason || 'missing turn/end'}`)
    }
    emit({ type: 'status', text: '正在补全剩余内容…' })
    nextPrompt = '上次输出因长度限制截断。仅从断点继续补完，保留原语言，不重复已输出内容，不重新生成结论块，不搜索。若截断在 JSON、链接或句子中，先完成它。写完剩余章节后结束。'
  }
}
