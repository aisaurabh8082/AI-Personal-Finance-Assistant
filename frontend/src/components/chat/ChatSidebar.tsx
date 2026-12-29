import { useRef, useState } from 'react'
import { Check, MessageCircle, MessagesSquare, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import type { ChatState } from '../../hooks/useAIChat'
import type { Conversation } from '../../types/ai-chat'

export function ChatEmptyState({ searching }: { searching: boolean }) {
  return <div className="chat-empty">
    <MessagesSquare aria-hidden />
    <strong>{searching ? 'No matching chats' : 'No conversations yet'}</strong>
    <p>{searching ? 'Try another conversation title.' : 'Send a message to start your first chat.'}</p>
  </div>
}

interface HistoryProps {
  state: ChatState
  openChat: (id: string | null) => void
}

function HistoryRow({ chat, state, openChat }: HistoryProps & { chat: Conversation }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(chat.title)
  const edit = useRef<HTMLButtonElement>(null)
  if (editing) return <form className="chat-row" onSubmit={event => {
    event.preventDefault()
    if (!title.trim()) return
    state.rename(chat.id, title)
    setEditing(false)
    requestAnimationFrame(() => edit.current?.focus())
  }}>
    <input aria-label="Conversation title" maxLength={120} autoFocus value={title}
      onChange={e => setTitle(e.target.value)} onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); setEditing(false); requestAnimationFrame(() => edit.current?.focus()) }
      }} />
    <button disabled={!title.trim()} aria-label="Save title"><Check /></button>
    <button type="button" aria-label="Cancel rename" onClick={() => setEditing(false)}><X /></button>
  </form>
  return <div className="chat-row" data-active={state.active?.id === chat.id}>
    <button className="chat-select" aria-current={state.active?.id === chat.id ? 'true' : undefined}
      onClick={() => openChat(chat.id)}><MessageCircle /><span>{chat.title}</span></button>
    <button aria-label={'Rename ' + chat.title} ref={edit} onClick={() => {
      setTitle(chat.title)
      setEditing(true)
    }}><Pencil /></button>
    <button aria-label={'Delete ' + chat.title} onClick={() => dialog.current?.showModal()}><Trash2 /></button>
    <dialog className="chat-confirm" ref={dialog} aria-label="Delete conversation">
      <h3>Delete conversation?</h3><p>This removes the entire chat. You can’t undo this.</p>
      <div className="chat:flex chat:justify-end chat:gap-2">
        <button onClick={() => dialog.current?.close()}>Cancel</button>
        <button disabled={state.busy && state.pending === chat.id} onClick={event => {
          const search = event.currentTarget.closest('aside')?.querySelector('input[type=search]') as HTMLInputElement | null
          dialog.current?.close()
          state.remove(chat.id)
          search?.focus()
        }}>Delete chat</button>
      </div>
    </dialog>
  </div>
}

export function ChatHistory(props: HistoryProps) {
  const { history, hasChats } = props.state
  return <div className="chat-history">
    <h3>Conversations</h3>
    {history.length ? history.map(chat => <HistoryRow {...props} chat={chat} key={chat.id} />)
      : <ChatEmptyState searching={!!props.state.query.trim() || hasChats} />}
    {props.state.historyHasMore && <button className="chat-more" disabled={props.state.historyLoading}
      onClick={props.state.loadMoreHistory}>{props.state.historyLoading ? 'Loading…' : 'Load more conversations'}</button>}
  </div>
}

export function ChatSidebar({ close, ...props }: HistoryProps & { close?: () => void }) {
  return <aside className="chat-side" aria-label="Conversation history">
    <div className="chat:flex chat:gap-2">
      <button className="chat-new" onClick={() => props.openChat(null)}><Plus />New Chat</button>
      {close && <button aria-label="Close history" onClick={close}><X /></button>}
    </div>
    <label className="chat-search"><Search size={17} />
      <input type="search" placeholder="Search chats" aria-label="Search conversations"
        maxLength={120} value={props.state.query} onChange={e => props.state.setQuery(e.target.value)} />
    </label>
    <ChatHistory {...props} />
    <small>Your conversations are saved to your account. Sign out when using a shared device.</small>
  </aside>
}
