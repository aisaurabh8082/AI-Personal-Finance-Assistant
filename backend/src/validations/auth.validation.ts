import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));
// Preserve whitespace and reject inputs bcrypt would silently truncate.
const passwordSchema = z.string()
  .refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password exceeds 72 bytes');

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema.min(1, 'Password is required'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registrationSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter at least 2 characters'),
  email: emailSchema,
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid Indian mobile number'),
  password: passwordSchema.refine(value => Array.from(value).length >= 8, 'Enter at least 8 characters'),
  confirmPassword: z.string(),
  acceptTerms: z.literal(true, { error: 'You must accept the terms' }),
}).refine(data => data.password === data.confirmPassword, {
  path: ['confirmPassword'],
  message: 'Passwords must match',
});

export type RegistrationInput = z.infer<typeof registrationSchema>;
