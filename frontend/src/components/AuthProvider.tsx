import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AuthContext, type Session } from '../hooks/useAuth'
import { currentUser, SessionExpired, signIn, signOut } from '../services/auth'
import type { LoginInput } from '../validations/registration'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const checking = useRef(false)
  const changing = useRef(false)
  const revision = useRef(0)

  const verifySession = useCallback(async () => {
    if (checking.current || changing.current) return
    checking.current = true
    const started = revision.current
    try {
      const user = await currentUser()
      if (started === revision.current) setSession({ status: 'authenticated', user })
    } catch (error) {
      // A delayed read must never undo a newer login or logout.
      if (started !== revision.current) return
      if (error instanceof SessionExpired) {
        setSession(old => ({ status: 'guest', expired: old.status === 'authenticated' }))
      } else {
        setSession({ status: 'unavailable', message: (error as Error).message })
      }
    } finally {
      checking.current = false
    }
  }, [])

  useEffect(() => {
    // Cancel the discarded Strict Mode mount before it sends a session request.
    const timer = window.setTimeout(verifySession, 0)
    return () => window.clearTimeout(timer)
  }, [verifySession])
  useEffect(() => {
    if (session.status !== 'authenticated') return
    // The cookie is deliberately unreadable in JS. Recheck idle sessions on return.
    const check = () => { if (!document.hidden) void verifySession() }
    const timer = window.setInterval(check, 60000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [session.status, verifySession])

  useEffect(() => {
    if (session.status !== 'guest' && session.status !== 'authenticated') return
    const keep = session.status === 'authenticated' ? 'goal-pending:' + session.user.id : ''
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('goal-pending:') && key !== keep) sessionStorage.removeItem(key)
      }
    } catch { /* Storage may be disabled. */ }
  }, [session])

  async function change(input?: LoginInput) {
    if (changing.current) return
    changing.current = true
    revision.current++
    try {
      if (input) setSession({ status: 'authenticated', user: await signIn(input) })
      else {
        await signOut()
        setSession({ status: 'guest', expired: false })
      }
    } finally {
      changing.current = false
    }
  }

  function retry() {
    setSession({ status: 'loading' })
    return verifySession()
  }

  return <AuthContext.Provider value={{ session, verifySession: session.status === 'unavailable' ? retry : verifySession, login: change, logout: () => change() }}>
    {children}
  </AuthContext.Provider>
}
