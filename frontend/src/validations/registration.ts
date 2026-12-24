import { z } from 'zod'

// Count Unicode code points for length and UTF-8 bytes for bcrypt, as on the server.
export const longEnough = (value: string) => Array.from(value).length >= 8
export const withinLimit = (value: string) => new TextEncoder().encode(value).length <= 72

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'))
export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password.').refine(withinLimit, 'Your password exceeds 72 bytes.'),
})
export type LoginInput = z.infer<typeof loginSchema>

export const registration = z.object({
  fullName: z.string().trim().min(2, 'Enter at least 2 characters.'),
  email,
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter 10 digits starting with 6, 7, 8 or 9.'),
  password: z.string().refine(longEnough, 'Use at least 8 characters.')
    .refine(withinLimit, 'Your password exceeds 72 bytes.'),
  confirmPassword: z.string(),
  acceptTerms: z.boolean().refine(Boolean, 'Accept the terms to continue.'),
}).refine(data => data.password === data.confirmPassword, {
  path: ['confirmPassword'], message: 'Passwords must match.',
})
