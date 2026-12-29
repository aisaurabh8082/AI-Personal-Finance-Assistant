import { PanelLeft, SquarePen } from 'lucide-react'

export function ChatHeader({ title, expanded, toggle, reset }: {
  title: string, expanded: boolean, toggle: () => void, reset: () => void
}) {
  return <header className="chat-header">
    <button aria-label="Toggle conversation history" aria-expanded={expanded} onClick={toggle}><PanelLeft /></button>
    <strong>{title}</strong>
    <span>AI chat</span>
    {!expanded && <button aria-label="New Chat" onClick={reset}><SquarePen /></button>}
  </header>
}
