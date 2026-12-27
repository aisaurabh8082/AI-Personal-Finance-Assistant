import type { AnalyticsRequest } from '../services/analytics.service'
import type { Dates } from './CustomDates'

export const periods = {
  this_month: 'This month', last_month: 'Last month', last_3_months: 'Last 3 months',
  last_6_months: 'Last 6 months', this_year: 'This year', last_year: 'Last year', custom: 'Custom date range',
} satisfies Record<AnalyticsRequest['period'], string>

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

export function validRange({ start, end }: Dates, max = today()) {
  return Boolean(start && end && start <= end && end <= max)
}

export function dateLabel(date: string, offset = 0) {
  const value = new Date(date + 'T00:00:00Z')
  value.setUTCDate(value.getUTCDate() + offset)
  return value.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function periodLabel(range: { startInclusive: string; endExclusive: string }) {
  return dateLabel(range.startInclusive) + ' – ' + dateLabel(range.endExclusive, -1)
}
