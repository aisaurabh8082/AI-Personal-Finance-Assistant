import { Briefcase, Car, CircleCheck, GraduationCap, Heart, House, Landmark, PiggyBank, Plane, Shield, Target, Timer, type LucideIcon } from 'lucide-react'
import type { FinancialGoal, GoalCategory, GoalSummary, Savings } from '../types/goal.types'
import { categories, priorities, statuses } from '../types/goal.types'
import { amount, money } from './finance'

const themes: Record<GoalCategory, [LucideIcon, string]> = {
  VEHICLE: [Car, '#255bad'], PROPERTY: [House, '#087956'], TRAVEL: [Plane, '#147289'],
  EMERGENCY_FUND: [Shield, '#ac3924'], EDUCATION: [GraduationCap, '#7142ac'],
  RETIREMENT: [Landmark, '#82500e'], WEDDING: [Heart, '#a13668'],
  BUSINESS: [Briefcase, '#354896'], OTHER: [Target, '#526276'],
}
export type GoalAction = 'Edit' | 'Delete' | 'Add Savings' | 'View Details' | 'Withdraw' | 'Pause' | 'Resume'
export type Selection = { action: 'View Details', id: string } | { action: GoalAction, goal: FinancialGoal } | { action: 'Create Goal' }


function Meter({ remaining, value }: { remaining: string, value: string }) {
  return <>
    <div className="welcome"><span>Remaining {amount(remaining)}</span>
      <strong>{value + '%'}</strong></div>
    <progress aria-label="Goal completion" max={100} value={Math.min(100, Math.max(0, Number(value)))} />
  </>
}

export function Summary({ data }: { data: GoalSummary }) {
  const rows: [string, string | number, LucideIcon][] = [
    ['Total goal amount', money(data.totalTargetAmount), Target],
    ['Total allocated savings', money(data.totalAllocatedSavings), PiggyBank],
    ['Active goals', data.activeGoals, Timer], ['Completed goals', data.completedGoals, CircleCheck],
  ]
  return <>
    <section className="metrics" aria-label="Goals summary">
      {rows.map(([label, value, Icon]) => <div className="panel metric" key={label}>
        <span className="tile"><Icon /></span><h3>{label}</h3><strong>{value}</strong>
      </div>)}
    </section>
    <section className="panel goal-overall">
      <h2>Overall goal progress</h2>
      <p>{money(data.totalAllocatedSavings)} allocated of {money(data.totalTargetAmount)} targeted</p>
      <Meter remaining={data.totalRemainingAmount} value={data.overallProgress} />
      <p>{data.overdueGoals} overdue ? {data.pausedGoals} paused</p>
    </section>
  </>
}

export function GoalInfo({ goal }: { goal: FinancialGoal }) {
  const [Icon, color] = themes[goal.category]
  return <div className="goal-info">
    <div className="welcome">
      <span style={{ color }}><Icon /> {categories[goal.category]}</span>
      <b className={'goal-status ' + goal.effectiveStatus}>{statuses[goal.effectiveStatus]}</b>
    </div>
    <h3>{goal.name}</h3>
    <p>{priorities[goal.priority]} priority · Target date <time>{goal.targetDate}</time></p>
    <p>{money(goal.allocatedSavings)} allocated of {money(goal.targetAmount)}</p>
    <Meter remaining={goal.remainingAmount} value={goal.progressPercentage} />
    <p>Required monthly savings · {goal.requiredMonthlySavings === null ? 'Not available' : money(goal.requiredMonthlySavings)}</p>
  </div>
}

export function SavingsCard({ data }: { data: Savings }) {
  return <section className="panel goal-info">
    <h2>Available savings</h2>
    <div className="goal-grid">
      <p>Recorded savings <strong>{money(data.totalRecordedSavings)}</strong></p>
      <p>Allocated to goals <strong>{money(data.totalAllocatedSavings)}</strong></p>
      <p>Unallocated savings <strong>{money(data.unallocatedSavings)}</strong></p>
    </div>
    <small>Recorded income minus expenses gives your recorded savings. Allocations reserve money for goals.
      The rest is available to allocate. These figures are based on your records, not verified bank balances.</small>
    {data.allocationShortfall !== '0.00' && <p role="alert" className="goal-warning">
      Allocation shortfall of {money(data.allocationShortfall)}. Recorded savings no longer cover your allocations.
      New contributions are blocked until savings are available. You can withdraw allocations or archive goals.
    </p>}
  </section>
}

export function GoalCard({ goal, open, blocked }: {
  goal: FinancialGoal, open: (selection: Selection) => void, blocked: boolean
}) {
  const status = goal.effectiveStatus
  const actions: GoalAction[] = ['View Details']
  if (status !== 'ARCHIVED') {
    actions.unshift('Add Savings')
    if (goal.allocatedSavings !== '0.00') actions.push('Withdraw')
    if (goal.lifecycleStatus === 'PAUSED') actions.push('Resume')
    else if (status !== 'COMPLETED') actions.push('Pause')
    actions.push('Edit', 'Delete')
  }
  return <article className="panel">
    <GoalInfo goal={goal} />
    <div className="actions">{actions.map(action =>
      <button key={action} className={action === 'Add Savings' ? 'add' : ''}
        disabled={action === 'Add Savings' && (blocked || status === 'COMPLETED' || status === 'PAUSED')}
        onClick={() => open({ action, goal })}>{action}</button>)}</div>
  </article>
}
