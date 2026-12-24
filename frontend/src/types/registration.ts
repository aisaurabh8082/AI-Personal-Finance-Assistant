import type { z } from 'zod'
import type { registration } from '../validations/registration'

export type Registration = z.infer<typeof registration>
export type RegistrationResult =
  | { ok: true; message: string }
  | { ok: false; message: string; errors?: Partial<Record<keyof Registration, string[]>> }
