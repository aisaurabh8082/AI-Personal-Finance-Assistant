import { createContext, useContext } from 'react'
import type { User } from '../services/auth'
import type { LoginInput } from '../validations/registration'

export type Session =
  | { status: 'loading' }
  | { status: 'unavailable'; message: string }
  | { status: 'guest'; expired: boolean }
  | { status: 'authenticated'; user: User }

export const AuthContext = createContext<{
  session: Session
  verifySession: () => Promise<void>
  login: (input: LoginInput) => Promise<void>
  logout: () => Promise<void>
} | null>(null)

export function useAuth() {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('AuthProvider is required.')
  return auth
}
