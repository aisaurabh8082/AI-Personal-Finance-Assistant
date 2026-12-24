import { useState } from 'react'
import type { ComponentProps } from 'react'
import { Eye, EyeOff, type LucideIcon } from 'lucide-react'

type Props = ComponentProps<'input'> & {
  label: string
  icon: LucideIcon
  error?: string
}

export function RegistrationField({ label, icon: Icon, error, type, name, ...input }: Props) {
  const [visible, show] = useState(false)
  const secret = type === 'password'
  const description = [name === 'password' && input.autoComplete === 'new-password' && 'requirements', error && name + '-error']
    .filter(Boolean).join(' ') || undefined

  return <div className="reg-field">
    <label htmlFor={name}>{label}</label>
    <div className="reg-control">
      <Icon size={18} aria-hidden />
      {name === 'mobile' && <span>+91</span>}
      <input {...input} name={name} id={name} type={secret && visible ? 'text' : type}
        aria-invalid={!!error} aria-describedby={description} required />
      {secret && <button type="button" onClick={() => show(!visible)}
        aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}>
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>}
    </div>
    {error && <small id={name + '-error'} role="alert">{error}</small>}
  </div>
}
