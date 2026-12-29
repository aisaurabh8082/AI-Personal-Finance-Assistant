import { Gauge, MessagesSquare } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { BudgetBell, type AlertSource } from './BudgetAlerts'
import { NavLink } from 'react-router'
import { ArrowLeftRight, ChartColumn, ChartPie, ChevronDown, LayoutDashboard, LogOut, Menu, PanelLeft, Settings, Sparkles, Target, TrendingUp, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'

function Sidebar({ close, children }: { close?: () => void, children: ReactNode }) {
  return <aside className="finance-nav" aria-label="Sidebar">
    <div className="reg-brand"><TrendingUp /><span>Finance Assistant</span>
      {close && <button onClick={close} aria-label="Close navigation"><X /></button>}
    </div>
    <nav aria-label="Main">
      <NavLink to="/dashboard" onClick={close} aria-label="Overview" title="Overview"><LayoutDashboard /><span>Overview</span></NavLink>
      <NavLink to="/transactions" onClick={close} aria-label="Transactions" title="Transactions"><ArrowLeftRight /><span>Transactions</span></NavLink>
      <NavLink to="/budgets" onClick={close} aria-label="Budgets" title="Budgets"><ChartPie /><span>Budgets</span></NavLink>
      <NavLink to="/goals" onClick={close} aria-label="Financial Goals" title="Financial Goals"><Target /><span>Financial Goals</span></NavLink>
      <NavLink to="/analytics" onClick={close} aria-label="Analytics" title="Analytics"><ChartColumn /><span>Analytics</span></NavLink>
      <NavLink to="/ai-usage" onClick={close} aria-label="AI Usage" title="AI Usage"><Gauge /><span>AI Usage</span></NavLink>
      <NavLink to="/ai-insights" onClick={close} aria-label="AI Insights" title="AI Insights"><Sparkles /><span>AI Insights</span></NavLink>
      <NavLink to="/ai-chat" onClick={close} aria-label="AI Assistant" title="AI Assistant"><MessagesSquare /><span>AI Assistant</span></NavLink>
      <NavLink to="/settings" onClick={close} aria-label="Settings" title="Settings"><Settings /><span>Settings</span></NavLink>
    </nav>
    {children}
  </aside>
}

export function DashboardLayout({ children, title, alerts }: { children: ReactNode, title?: string, alerts?: AlertSource }) {
  const { session, logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [compact, setCompact] = useState(false)
  const [mobile, setMobile] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const profile = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  if (session.status !== 'authenticated') return null
  const { fullName, email } = session.user
  const names = fullName.trim().split(/\s+/)
  const initials = names.filter((_, i) => i === 0 || i === names.length - 1)
    .map(name => Array.from(name)[0]).join('').toUpperCase()

  async function leave() {
    if (drawer.current?.open) drawer.current.close()
    setOpen(false)
    setBusy(true)
    setError('')
    try {
      await logout()
    } catch (reason) {
      setError('Logout could not be confirmed. ' + (reason as Error).message)
      setBusy(false)
    }
  }

  const action = <button disabled={busy} onClick={leave} aria-label="Logout" title="Logout">
    <LogOut /><span>{busy ? 'Logging out…' : 'Logout'}</span>
  </button>
  const details = <span className="account"><strong>{fullName}</strong><small>{email}</small></span>
  return <div className={compact ? 'workspace compact' : 'workspace'} onPointerDown={event => {
    if (!profile.current?.contains(event.target as Node)) setOpen(false)
  }}>
    <title>{(title ?? 'Dashboard') + ' | Finance Assistant'}</title>
    <Sidebar>{action}</Sidebar>
    <dialog ref={drawer} aria-label="Navigation" onClose={() => setMobile(false)}
      onClick={event => { if (event.target === drawer.current) drawer.current.close() }}>
      {mobile && <Sidebar close={() => drawer.current?.close()}>{action}</Sidebar>}
    </dialog>
    <div className="finance-body">
      <header>
        <button className="collapse" aria-label="Toggle sidebar" aria-expanded={!compact} onClick={() => setCompact(!compact)}><PanelLeft /></button>
        <button className="drawer-toggle" aria-label="Open navigation" onClick={() => {
          setMobile(true)
          drawer.current?.showModal()
        }}><Menu /></button>
        <h1>{title ?? 'Overview'}</h1>
        <BudgetBell source={alerts} />
        <div className="profile" ref={profile} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
        }} onKeyDown={event => {
          if (event.key === 'Escape') {
            setOpen(false)
            profile.current?.querySelector('button')?.focus()
          }
        }}>
          <button aria-label={'Profile for ' + fullName} aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="avatar">{initials}</span>{details}<ChevronDown size={16} />
          </button>
          {open && <div className="panel dropdown">{details}{action}</div>}
        </div>
      </header>
      <main>{error && <p role="alert">{error}</p>}{children}</main>
    </div>
  </div>
}
