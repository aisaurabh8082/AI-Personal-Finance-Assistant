import { useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, LoaderCircle, LockKeyhole, Mail } from 'lucide-react'
import { FinanceIntro } from '../components/FinanceIntro'
import { RegistrationField } from '../components/RegistrationField'
import { useAuth } from '../hooks/useAuth'
import { loginSchema, type LoginInput } from '../validations/registration'
import '../styles/register.css'

export default function Login() {
  const { login, session } = useAuth()
  const { state } = useLocation()
  const pending = useRef(false)
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema), mode: 'onTouched',
  })

  async function submit(input: LoginInput) {
    if (pending.current) return
    pending.current = true
    try {
      await login(input)
    } catch (error) {
      setError('root', { message: (error as Error).message })
    } finally {
      pending.current = false
    }
  }

  return <main className="register">
    <title>Sign in | Finance Assistant</title>
    <FinanceIntro />
    <section className="reg-panel">
      <div className="reg-content">
        <h1>Welcome back</h1>
        <p>Sign in to your Finance Assistant account.</p>
        {state?.registered ? <p role="status" className="auth-note">Account created. Sign in to continue.</p>
          : session.status === 'guest' && session.expired &&
            <p role="status" className="auth-note">Your session has ended. Please sign in again.</p>}
        <form noValidate aria-busy={isSubmitting} onSubmit={event => {
          event.preventDefault()
          if (!pending.current) void handleSubmit(submit)(event)
        }}>
          <RegistrationField label="Email address" icon={Mail} type="email" autoComplete="username"
            placeholder="you@example.com" {...register('email')} error={errors.email?.message} readOnly={isSubmitting} />
          <RegistrationField label="Password" icon={LockKeyhole} type="password" autoComplete="current-password"
            placeholder="Enter your password" {...register('password')} error={errors.password?.message} readOnly={isSubmitting} />
          <span className="forgot">Forgot password? <span>Coming soon</span></span>
          {errors.root && <small role="alert">{errors.root.message}</small>}
          <button type="submit" className="reg-submit" disabled={isSubmitting}>
            {isSubmitting ? <>Signing in… <LoaderCircle size={19} /></> : <>Sign In <ArrowRight size={19} /></>}
          </button>
        </form>
        <footer>New to Finance Assistant? <Link to="/register">Create Account</Link></footer>
      </div>
    </section>
  </main>
}
