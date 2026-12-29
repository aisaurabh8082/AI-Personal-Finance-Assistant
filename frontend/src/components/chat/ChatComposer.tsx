import { useLayoutEffect, type RefObject } from 'react'
import { ArrowUp, ShieldCheck } from 'lucide-react'
import type { ChatState } from '../../hooks/useAIChat'

export function ChatPrivacyNotice({ state }: { state: ChatState }) {
  const { consented } = state
  return <div className="chat-notice" id="chat-notice">
    <ShieldCheck size={15} aria-hidden />
    <div>
      <p>Chat titles and messages are saved to your account. Messages you send are processed by the configured AI provider to generate a reply. Avoid passwords, one-time codes, API keys, bank credentials, Aadhaar or PAN numbers. Conversation deletion removes live records; backups and provider retention follow their respective policies.</p>
      <label>
        <input type="checkbox" checked={consented} disabled={state.consentBusy || state.busy || !state.status}
          onChange={event => {
            if (event.target.checked) void state.acceptConsent()
            else void state.revokeConsent()
          }} />
        {consented ? 'I have accepted the AI chat privacy notice.' : 'I understand and consent to sending chat messages to the configured AI provider.'}
      </label>
      {state.status && !state.status.available && state.status.reason !== 'AI_CHAT_CONSENT_REQUIRED'
        && <small>AI chat is currently unavailable. Saved conversation history remains accessible.</small>}
      {state.status?.available && state.status.remainingGenerations === 0
        && <small>Your available AI generation allowance has been reached.</small>}
    </div>
  </div>
}

export function ChatComposer({ state, inputRef }: { state: ChatState, inputRef: RefObject<HTMLTextAreaElement | null> }) {
  const { input, setInput, busy, limit, canSend } = state
  useLayoutEffect(() => {
    const area = inputRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = area.scrollHeight + 'px'
  }, [input, inputRef])
  return <footer className="chat-footer">
    <ChatPrivacyNotice state={state} />
    <form onSubmit={event => { event.preventDefault(); state.send() }}>
      <textarea ref={inputRef} rows={1} aria-label="Message AI Assistant" aria-describedby="chat-notice"
        autoComplete="off" spellCheck={false} placeholder="Ask a question about your finances…"
        disabled={busy} maxLength={limit} value={input} onChange={e => setInput(e.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (!event.repeat) state.send()
          }
        }} />
      {input.length >= limit * .85 && <small role="status">{input.length}/{limit}</small>}
      <button disabled={!canSend} aria-label="Send message"><ArrowUp /></button>
    </form>
    <small>AI-generated information may be inaccurate and is intended for educational purposes, not professional financial advice.</small>
  </footer>
}
