import { useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, CheckCircle2, Circle, LoaderCircle, LockKeyhole, Mail, Smartphone, UserRound } from 'lucide-react'
import { registration, longEnough, withinLimit } from '../validations/registration'
import type { Registration } from '../types/registration'
import { registerUser } from '../services/registration'
import { RegistrationField } from '../components/RegistrationField'
import { FinanceIntro } from '../components/FinanceIntro'
import '../styles/register.css'

const defaults: Registration = {
  fullName: '', email: '', mobile: '', password: '', confirmPassword: '', acceptTerms: false,
}

function Requirement({ met, label }: { met: boolean; label: string }) {
  const Icon = met ? CheckCircle2 : Circle
  return <span className={met ? 'met' : ''}>
    <Icon size={14} aria-hidden />
    <span className="reg-hidden">{met ? 'Met: ' : 'Pending: '}</span>{label}
  </span>
}

export default function Register() {
  const [success, setSuccess] = useState('')
  const pending = useRef(false)
  const { register, control, handleSubmit, reset, setError, formState: { errors, isSubmitting } } =
    useForm<Registration>({ resolver: zodResolver(registration), defaultValues: defaults, mode: 'onTouched' })
  const password = useWatch({ control, name: 'password' })

  async function submit(input: Registration) {
    // Guard rapid Enter presses before React paints the disabled state.
    if (pending.current) return
    pending.current = true
    try {
      const result = await registerUser(input)
      if (result.ok) {
        reset(defaults)
        setSuccess(result.message)
        return
      }
      let focused = false
      // Only bind server errors to known form fields.
      for (const field of Object.keys(defaults) as (keyof Registration)[]) {
        const message = result.errors?.[field]?.[0]
        if (message) {
          setError(field, { type: 'server', message }, { shouldFocus: !focused })
          focused = true
        }
      }
      if (!focused) setError('root', { message: result.message })
    } finally {
      pending.current = false
    }
  }

  return <main className="register">
    <title>Create account | Finance Assistant</title>
    <FinanceIntro />
    <section className="reg-panel">
      <div className="reg-content">
        {success ? <div role="status" className="reg-success">
          <CheckCircle2 size={48} />
          <h1>{success}</h1>
          <p>Your account is ready. Sign in is coming soon.</p>
        </div> : <>
          <h1>Create your account</h1>
          <p>Get started with Finance Assistant.</p>
          <form noValidate onSubmit={event => { event.preventDefault(); if (!pending.current) void handleSubmit(submit)(event) }} aria-busy={isSubmitting}>
            <RegistrationField label="Full name" icon={UserRound} autoComplete="name" placeholder="Enter your full name"
              {...register('fullName')} error={errors.fullName?.message} readOnly={isSubmitting} />
            <RegistrationField label="Email address" icon={Mail} autoComplete="email" type="email" placeholder="you@example.com"
              {...register('email')} error={errors.email?.message} readOnly={isSubmitting} />
            <RegistrationField label="Mobile number" aria-label="Mobile number, India +91" icon={Smartphone}
              autoComplete="tel-national" type="tel" inputMode="numeric" placeholder="10-digit mobile number"
              {...register('mobile')} error={errors.mobile?.message} readOnly={isSubmitting} />
            <div>
              <RegistrationField label="Password" icon={LockKeyhole} type="password" autoComplete="new-password"
                placeholder="Create a password" {...register('password', { deps: ['confirmPassword'] })}
                error={errors.password?.message} readOnly={isSubmitting} />
              <div id="requirements" aria-live="polite">
                <Requirement met={longEnough(password)} label="At least 8 characters" />
                <Requirement met={!!password && withinLimit(password)} label="Max 72 bytes" />
              </div>
            </div>
            <RegistrationField label="Confirm password" icon={LockKeyhole} type="password" autoComplete="new-password"
              placeholder="Re-enter your password" {...register('confirmPassword')}
              error={errors.confirmPassword?.message} readOnly={isSubmitting} />
            <div>
              <label className="reg-terms">
                <input type="checkbox" required {...register('acceptTerms')} disabled={isSubmitting}
                  aria-invalid={!!errors.acceptTerms} aria-describedby="terms-detail" />
                I agree to the terms and conditions
              </label>
              <div id="terms-detail">
                <span>Demo only. Terms have not been published.</span>
                {errors.acceptTerms && <small role="alert">{errors.acceptTerms.message}</small>}
              </div>
            </div>
            {errors.root && <small role="alert">{errors.root.message}</small>}
            <button className="reg-submit" disabled={isSubmitting} type="submit">
              {isSubmitting ? <>Creating account… <LoaderCircle size={19} /></> : <>Create Account <ArrowRight size={19} /></>}
            </button>
          </form>
          <footer>Already have an account? <a role="link" aria-disabled="true">Sign in</a> (coming soon)</footer>
        </>}
      </div>
    </section>
  </main>
}
