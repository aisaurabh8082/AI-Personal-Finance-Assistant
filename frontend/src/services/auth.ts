import { z } from 'zod'
import type { LoginInput } from '../validations/registration'
import { apiRequest } from './api'

const user = z.object({ id: z.string().min(1), fullName: z.string().min(1), email: z.email() })
export type User = z.infer<typeof user>
const success = z.object({ status: z.literal('success') })
const session = success.extend({ data: z.object({ user }) })

export class SessionExpired extends Error {}

async function request(action: 'login' | 'logout' | 'me', input?: LoginInput) {
  const read = action === 'me'
  let response: Response
  try {
    response = await apiRequest('/api/auth/' + action, {
      credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000),
      ...(read ? {} : {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input ?? {}),
      }),
    })
  } catch {
    throw new Error('Could not reach Finance Assistant. Check your connection and try again.')
  }
  switch (response.status) {
    case 200: return response.json().catch(() => null) as Promise<unknown>
    case 400: throw new Error('Check your details and try again.')
    case 401:
      if (read) throw new SessionExpired()
      throw new Error(action === 'login' ? 'Invalid email or password.' : 'Could not confirm logout.')
    case 403: throw new Error('Request blocked. Open Finance Assistant from the trusted site and try again.')
    case 429: throw new Error('Too many attempts. Please try again later.')
    default: throw new Error('The server could not complete your request. Please try again later.')
  }
}

export async function currentUser() {
  const result = session.safeParse(await request('me'))
  if (!result.success) throw new Error('Could not verify your session.')
  return result.data.data.user
}

export async function signIn(input: LoginInput) {
  if (!session.safeParse(await request('login', input)).success) throw new Error('Could not confirm sign in.')
  // Verify the browser actually accepted the HttpOnly cookie.
  try {
    return await currentUser()
  } catch (error) {
    if (error instanceof SessionExpired) throw new Error('Allow cookies for this site and sign in again.')
    throw error
  }
}

export async function signOut() {
  if (!success.safeParse(await request('logout')).success) throw new Error('Could not confirm logout.')
}
