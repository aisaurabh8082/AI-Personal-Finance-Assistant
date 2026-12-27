import type { SpendingCategory } from '../services/dashboard'

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
})

// Intl accepts exact decimal strings, including values beyond Number.MAX_SAFE_INTEGER.
export function money(value: string) {
  return inr.format(value as `${number}`)
}

export function monthKey(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit',
  }).formatToParts(date)
  return parts.find(part => part.type === 'year')!.value + '-' + parts.find(part => part.type === 'month')!.value
}

const palette = ['#087956', '#3264b5', '#c25028', '#7950b5', '#157588', '#ae3873']
export function categoryColor({ category }: SpendingCategory, index: number) {
  return category.color && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(category.color)
    ? category.color : palette[index % palette.length]
}

export function amount(value?: string | null) {
  return value == null ? 'Unavailable' : money(value)
}

export function estimatedCost(value?: string | null, currency = 'USD') {
  if (value == null) return 'Unknown'
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency,
    maximumSignificantDigits: 12 }).format(value as `${number}`)
}
