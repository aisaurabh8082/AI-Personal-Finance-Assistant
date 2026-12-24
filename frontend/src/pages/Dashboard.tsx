import { useState } from 'react'
import { ChartPie, LogOut, Target, TrendingUp, Wallet } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import '../styles/dashboard.css'

const upcoming = [
  { Icon: Wallet, title: 'Transactions', description: 'Keep track of income and everyday expenses.' },
  { Icon: ChartPie, title: 'Spending insights', description: 'See how your spending changes by category.' },
  { Icon: Target, title: 'Savings goals', description: 'Set a target and follow your progress.' },
]

export default function Dashboard() {
  const { session, logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (session.status !== 'authenticated') return null
  const { fullName, email } = session.user
  const names = fullName.trim().split(/\s+/)
  const initials = names.filter((_, i) => i === 0 || i === names.length - 1)
    .map(name => Array.from(name)[0]).join('').toUpperCase()

  async function leave() {
    setBusy(true)
    setError('')
    try {
      await logout()
    } catch (reason) {
      setError('Logout could not be confirmed. ' + (reason as Error).message)
      setBusy(false)
    }
  }

  return <div className="workspace">
    <title>Dashboard | Finance Assistant</title>
    <header>
      <div className="reg-brand"><TrendingUp aria-hidden /> Finance Assistant</div>
      <button disabled={busy} onClick={leave}><LogOut size={17} />{busy ? 'Logging out…' : 'Logout'}</button>
    </header>
    <main>
      {error && <p role="alert">{error}</p>}
      <div className="identity"><span aria-hidden>{initials}</span>
        <div><h1>Welcome, {fullName}</h1><span>{email}</span></div>
      </div>
      <h2>Coming soon</h2>
      <div className="upcoming">{upcoming.map(({ Icon, title, description }) =>
        <section key={title}><Icon aria-hidden /><h3>{title}</h3>{description}</section>)}</div>
    </main>
  </div>
}
