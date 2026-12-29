import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ChatMessage } from '../../types/ai-chat'
import type { ChatState } from '../../hooks/useAIChat'
import { GenerativeUIRenderer } from './GenerativeUIRenderer'

function Timestamp({ time }: { time: string }) {
  const date = new Date(time)
  return <time dateTime={date.toISOString()}>{date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</time>
}

export function UserMessage({ message }: { message: ChatMessage }) {
  return <article className="chat-user" aria-label="You">
    <div>{message.content}</div><Timestamp time={message.createdAt} />
  </article>
}

interface AssistantProps {
  message: ChatMessage
  onError: (text: string) => void
  evidence?: ReactNode
  chart?: ReactNode
  feedback?: ReactNode
  regenerate?: ReactNode
}

export function AssistantMessage({ message, onError, evidence, chart, feedback, regenerate }: AssistantProps) {
  const [copied, setCopied] = useState(false)
  const completed = message.status === 'COMPLETED'
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopied(true)
      onError('')
    } catch {
      setCopied(false)
      onError('Could not copy the response. Select the text to copy it manually.')
    }
  }
  return <article className="chat-assistant" aria-label="AI Assistant">
    <i><Sparkles size={18} /></i>
    <div><strong>AI Assistant</strong><p>{completed ? message.content
      : message.status === 'CANCELLED' ? 'Response cancelled.' : 'The response could not be completed.'}</p>{evidence}{chart}
      <div className="chat:flex chat:items-center chat:gap-3">
        <Timestamp time={message.createdAt} />
        {completed && <button onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy response'}</button>}
        {completed && feedback}{completed && regenerate}
      </div>
    </div>
  </article>
}

export function ChatTypingIndicator() {
  return <div className="chat-typing" role="status"><Sparkles size={18} />Generating response…</div>
}

export function ChatErrorState({ text }: { text: string }) {
  return <p role="alert">{text}</p>
}

export function ChatMessageList({ state }: { state: ChatState }) {
  const list = useRef<HTMLDivElement>(null)
  const messages = state.active?.messages
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [messages, state.error])
  return <div role="log" aria-label="Messages" className="chat-scroll" ref={list} tabIndex={0}>
    <div className="chat-thread">
      {state.hasOlderMessages && <button className="chat-more" disabled={state.messagesLoading}
        onClick={() => { void state.loadOlderMessages() }}>
        {state.messagesLoading ? 'Loading…' : 'Load earlier messages'}
      </button>}
      {state.messagesLoading && !messages?.length && <p role="status">Loading conversation…</p>}
      {messages?.map(m => m.role === 'USER' ? <UserMessage key={m.id} message={m} />
        : m.status === 'PENDING' ? <ChatTypingIndicator key={m.id} />
        : <AssistantMessage key={m.id} message={m} onError={state.setError} chart={m.visualizations ? <GenerativeUIRenderer visualizations={m.visualizations} /> : undefined} />)}
      {state.error && <ChatErrorState text={state.error} />}
    </div>
  </div>
}
