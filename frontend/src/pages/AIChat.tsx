import { useEffect, useRef, useState } from 'react'
import { DashboardLayout } from '../components/DashboardLayout'
import { ChatComposer } from '../components/chat/ChatComposer'
import { ChatHeader } from '../components/chat/ChatHeader'
import { ChatMessageList } from '../components/chat/ChatMessageList'
import { ChatSidebar } from '../components/chat/ChatSidebar'
import { ChatWelcome } from '../components/chat/ChatWelcome'
import { useAIChat } from '../hooks/useAIChat'
import { useAuth } from '../hooks/useAuth'
import '../styles/ai-chat.css'

export default function AIChat() {
  const { session } = useAuth()
  if (session.status !== 'authenticated') return null
  return <AIChatSession key={session.user.id} />
}

function AIChatSession() {
  const state = useAIChat()
  const input = useRef<HTMLTextAreaElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [mobile, setMobile] = useState(() => window.innerWidth <= 900)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const viewport = window.visualViewport
    function resize() {
      setMobile(window.innerWidth <= 900)
      if (window.innerWidth > 900 && drawer.current?.open) drawer.current.close()
      if (viewport && viewport.scale === 1) {
        root.current?.closest<HTMLElement>('.finance-body')?.style.setProperty('--chat-height', viewport.height + 'px')
      }
    }
    resize()
    window.addEventListener('resize', resize)
    viewport?.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      viewport?.removeEventListener('resize', resize)
    }
  }, [])

  function close() {
    drawer.current?.close()
    setOpen(false)
  }
  function openChat(id: string | null) {
    if (mobile) close()
    state.select(id)
    requestAnimationFrame(() => input.current?.focus())
  }

  const history = { state, openChat }
  return <DashboardLayout title="AI Assistant">
    <div className="chat-shell" ref={root}>
      {!mobile && !collapsed && <ChatSidebar {...history} />}
      <dialog ref={drawer} className="chat-drawer" aria-label="Chats" onClose={() => setOpen(false)}>
        {open && <ChatSidebar {...history} close={close} />}
      </dialog>
      <section className="chat-main" aria-label="Chat workspace">
        <ChatHeader title={state.active?.title ?? 'New conversation'} expanded={mobile ? open : !collapsed}
          reset={() => openChat(null)} toggle={() => {
            if (!mobile) return setCollapsed(!collapsed)
            setOpen(true)
            drawer.current?.showModal()
          }} />
        {state.active ? <ChatMessageList state={state} key={state.active.id} /> :
          <div className="chat-scroll" tabIndex={0}>
            {state.error && <p role="alert">{state.error}</p>}
            <ChatWelcome choose={text => { state.setInput(text); input.current?.focus() }} />
          </div>}
        <ChatComposer state={state} inputRef={input} />
      </section>
    </div>
  </DashboardLayout>
}
