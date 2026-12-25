import { useCallback, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { categories, priorities, category, priority, type FinancialGoal, type Savings } from '../types/goal.types'
import { today, financialAmount } from '../validations/transaction'
import { Dialog } from './TransactionDialogs'
import { money } from './finance'
import { GoalInfo, type Selection } from './GoalPanels'
import { History, QueryState } from './GoalQueries'
import { useGoalQuery, type Mutations } from '../hooks/useGoals'
import * as api from '../services/goal.service'

type Props = { close: () => void, mutation: Mutations }
const date = z.iso.date('Choose a valid date.').refine(v => v >= '0001-01-01', 'Choose a valid date.')
function paise(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole + fraction.padEnd(2, '0'))
}

function Form<T>({ title, close, mutation, schema, children, save, disabled }: Props & {
  title: string, schema: z.ZodType<T>, children: ReactNode, save: (data: T) => void, disabled?: boolean
}) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { busy, error, uncertain } = mutation
  const messages = { ...errors }
  for (const [key, list] of Object.entries(error?.fields ?? {})) {
    if (key !== 'code') messages[key] = list.join(' ')
  }
  return <Dialog title={title} close={close} busy={busy}>
    <form className="tx-form" noValidate onChange={() => { if (!uncertain) mutation.clear() }} onSubmit={event => {
      event.preventDefault()
      if (busy || uncertain || disabled) return
      const form = event.currentTarget
      const result = schema.safeParse(Object.fromEntries(new FormData(form)))
      const issues: Record<string, string> = {}
      for (const issue of result.error?.issues ?? []) issues[String(issue.path[0])] ??= issue.message
      setErrors(issues)
      for (const field of form.querySelectorAll<HTMLInputElement>('input,select,textarea')) {
        field.setAttribute('aria-invalid', String(!!issues[field.name]))
        field.setAttribute('aria-describedby', 'goal-error-' + field.name)
      }
      if (!result.success) form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
      else save(result.data)
    }}>
      <fieldset className="tx-inputs" disabled={busy || uncertain}>{children}</fieldset>
      {Object.entries(messages).map(([key, message]) =>
        <span key={key} id={'goal-error-' + key} role="alert">{message}</span>)}
      {error && <p role="alert">{error.message} {uncertain && 'Change unconfirmed. Close and review your goals before trying again.'}
        {error.code === 'IDEMPOTENCY_CONFLICT' && ' Review history before making another request.'}</p>}
      <div className="actions"><button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="add" disabled={busy || uncertain || disabled}>{busy ? 'Saving…' : title}</button></div>
    </form>
  </Dialog>
}

function GoalForm({ goal, ...props }: Props & { goal?: FinancialGoal }) {
  const [unchanged, setUnchanged] = useState(false)
  const schema = z.object({
    name: z.string().trim().min(1, 'Enter a goal name.').max(100, 'Use at most 100 characters for the name.'),
    description: z.string().max(500, 'Use at most 500 characters for the description.').transform(v => v || null),
    category, priority,
    targetAmount: financialAmount.pipe(z.string().refine(v => !goal || paise(v) >= paise(goal.allocatedSavings),
      'Target cannot be below allocated savings.')),
    targetDate: date.refine(v => v === goal?.targetDate || v >= today(), 'Choose today or a later target date.'),
  })
  return <Form title={goal ? 'Edit Goal' : 'Create Goal'} {...props} schema={schema} save={data => {
    if (!goal) return props.mutation.run(() => api.createGoal(data))
    const patch = Object.fromEntries(Object.entries(data).filter(([key, value]) => goal[key as keyof typeof data] !== value))
    if (!Object.keys(patch).length) return setUnchanged(true)
    void props.mutation.run(() => api.updateGoal(goal.id, patch))
  }}>
    <label>Goal name<input name="name" defaultValue={goal?.name} /></label>
    <label>Description (optional)<textarea name="description" defaultValue={goal?.description ?? ''} /></label>
    <label>Goal category<select name="category" defaultValue={goal?.category ?? ''}>
      <option value="">Choose category</option>{Object.entries(categories).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>Target amount (INR)<input inputMode="decimal" name="targetAmount" defaultValue={goal?.targetAmount} /></label>
    <label>Target date<input type="date" name="targetDate" defaultValue={goal?.targetDate} min={goal ? undefined : today()} /></label>
    <label>Priority<select name="priority" defaultValue={goal?.priority ?? 'MEDIUM'}>
      {Object.entries(priorities).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    {unchanged && <span role="alert">Change at least one field.</span>}
  </Form>
}

function Allocation({ goal, available, ...props }: Props & { goal: FinancialGoal, available?: Savings }) {
  const withdraw = !available
  const cap = available && paise(available.unallocatedSavings) < paise(goal.remainingAmount)
    ? available.unallocatedSavings : goal.remainingAmount
  const limit = withdraw ? goal.allocatedSavings : cap
  const label = withdraw ? 'Withdrawal' : 'Contribution'
  const start = today(new Date(goal.createdAt))
  const dateKey = withdraw ? 'withdrawalDate' : 'contributionDate'
  const schema = z.object({
    [dateKey]: date.refine(v => v >= start && v <= today(), 'Choose a date from goal creation through today.'),
    amount: financialAmount.pipe(z.string().refine(v => paise(v) <= paise(limit),
      withdraw ? 'Cannot exceed allocated savings.' : 'Cannot exceed available savings or the remaining target.')),
    notes: z.string().max(500, 'Use at most 500 characters for notes.'),
  })
  const disabled = limit === '0.00' || (!!available && (available.allocationShortfall !== '0.00' ||
    !['ACTIVE','OVERDUE'].includes(goal.effectiveStatus)))
  return <Form title={withdraw ? 'Withdraw Savings' : 'Add Savings'} {...props} schema={schema}
    disabled={disabled} save={data => {
      const body = { amount: data.amount, notes: data.notes }
      void props.mutation.run(withdraw
        ? { kind: 'Withdraw', id: goal.id, body: { ...body, withdrawalDate: data[dateKey] } }
        : { kind: 'Add Savings', id: goal.id, body: { ...body, contributionDate: data[dateKey] } })
    }}>
    <strong>{goal.name}</strong>
    <p>Allocated savings · {money(goal.allocatedSavings)}</p>
    {available ? <><p>Target {money(goal.targetAmount)} · Remaining {money(goal.remainingAmount)}</p>
      <p>Available unallocated savings · {money(available.unallocatedSavings)}</p>
      <p>Maximum contribution · {money(limit)} · Shortfall {money(available.allocationShortfall)}</p></>
      : <p>Maximum withdrawal · {money(limit)}. This releases savings without recording income.</p>}
    {disabled && <p role="alert">This goal has no eligible amount for this operation.</p>}
    <label>{label} amount (INR)<input inputMode="decimal" name="amount" /></label>
    <label>{label} date<input type="date" name={dateKey} defaultValue={today()} min={start} max={today()} /></label>
    <label>Notes (optional)<textarea name="notes" /></label>
  </Form>
}

function Deposit({ goal, ...props }: Props & { goal: FinancialGoal }) {
  const available = useGoalQuery(api.getAvailableSavings)
  return available.data ? <Allocation {...props} goal={goal} available={available.data} />
    : <Dialog title="Add Savings" close={props.close}><QueryState query={available} /></Dialog>
}

export function GoalDialogs({ selection, open, ...props }: Props & {
  selection: Selection, open: (value: Selection) => void
}) {
  if (selection.action === 'Create Goal') return <GoalForm {...props} />
  return <Selected {...props} action={selection.action} id={'id' in selection ? selection.id : selection.goal.id} open={open} />
}

function Selected({ action, id, open, ...props }: Props & {
  action: Selection['action'], id: string, open: (value: Selection) => void
}) {
  const details = useGoalQuery(useCallback((signal: AbortSignal) => api.getGoalDetails(id, signal), [id]))
  const goal = details.data
  if (!goal) return <Dialog title="Loading goal" close={props.close}><QueryState query={details} /></Dialog>
  if (action === 'View Details' || goal.effectiveStatus === 'ARCHIVED') return <Dialog title="Goal Details" close={props.close}>
    <GoalInfo goal={goal} /><p>{goal.description}</p><p>Months remaining · {goal.monthsRemaining}</p>
    {goal.effectiveStatus !== 'ARCHIVED' && goal.allocatedSavings !== '0.00' &&
      <button className="add" onClick={() => open({ action: 'Withdraw', goal })}>Withdraw</button>}
    <History id={id} />
  </Dialog>
  if (action === 'Edit') return <GoalForm goal={goal} {...props} />
  if (action === 'Add Savings') return <Deposit goal={goal} {...props} />
  if (action === 'Withdraw') return <Allocation goal={goal} {...props} />
  if (action === 'Delete') return <Form title="Delete Goal" {...props}
    schema={z.object({ confirm: z.literal('on', 'Confirm archival first.') })} save={() => props.mutation.run(() => api.archiveGoal(id))}>
    <strong>{goal.name}</strong>
    <p>Target {money(goal.targetAmount)} · Allocated savings {money(goal.allocatedSavings)}</p>
    <p>Archiving will release {money(goal.allocatedSavings)}. Contribution history will be preserved.
      Income and expense transactions will remain unchanged.</p>
    <label>Confirm archival<input type="checkbox" name="confirm" /></label>
  </Form>
  return <Form title={action + ' Goal'} {...props} schema={z.object({})}
    save={() => props.mutation.run(() => action === 'Pause' ? api.pauseGoal(id) : api.resumeGoal(id))}>
    <p>{action} {goal.name}? Allocated savings will remain reserved.</p>
  </Form>
}
