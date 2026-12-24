import { z } from 'zod'
import type { Registration, RegistrationResult } from '../types/registration'
import { apiRequest } from './api'

const success = z.object({
  status: z.literal('success'),
  message: z.string().min(1),
  data: z.object({ user: z.object({ id: z.string().min(1) }) }),
})
const validationFailure = z.object({
  errors: z.record(z.string(), z.array(z.string())),
})

export async function registerUser(input: Registration): Promise<RegistrationResult> {
  try {
    const response = await apiRequest('/api/auth/register', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(20000),
    })
    const body: unknown = await response.json().catch(() => null)
    switch (response.status) {
      case 201: {
        const result = success.safeParse(body)
        if (result.success) return { ok: true, message: result.data.message }
        return { ok: false, message: 'We could not confirm your registration.' }
      }
      case 400:
        return { ok: false, message: 'Check your registration details.', errors: validationFailure.safeParse(body).data?.errors }
      case 403: return { ok: false, message: 'Registration was blocked. Check the site address.' }
      case 409:
        return { ok: false, message: 'This email is already registered.', errors: { email: ['This email is already registered.'] } }
      case 429:
        return { ok: false, message: 'Too many attempts. Please try again later.' }
      default:
        return { ok: false, message: 'The server could not complete registration. Please try again later.' }
    }
  } catch {
    return { ok: false, message: 'Could not reach Finance Assistant. Check your connection and try again.' }
  }
}
