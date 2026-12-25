import { Link } from 'react-router'
import type { DashboardData } from '../services/dashboard'
import { statuses } from '../types/goal.types'
import { Summary } from './GoalPanels'
import { money } from './finance'
import '../styles/goals.css'

export function DashboardGoals({ data, retry }: { data: DashboardData['financialGoals'], retry: () => void }) {
  return <section className="dashboard-goals" aria-label="Financial Goals Overview">
    <div className="panel-heading">
      <div><h2>Financial Goals Overview</h2><p>Current goal progress across all months</p></div>
      <Link to="/goals">View All Goals</Link>
    </div>
    {!data ? <p role="alert">Goal progress unavailable. <button onClick={retry}>Retry goals</button></p>
      : !data.totalGoals ? <p className="panel">No financial goals yet. <Link to="/goals">Create your first goal</Link></p>
      : <>
        <Summary data={data} />
        <p>{data.totalGoals} goals · {money(data.unallocatedSavings)} available to allocate</p>
        {data.allocationShortfall !== '0.00' && <p className="goal-warning" role="alert">
          Allocation shortfall of {money(data.allocationShortfall)}. Recorded savings cannot cover existing goal allocations.
          {' '}<Link to="/goals">Review allocations</Link></p>}
        <div className="goal-grid">{data.preview.map(row => <article key={row.id} className="panel goal-info">
          <div className="welcome"><Link to={'/goals?goal=' + row.id}>{row.name}</Link>
            <span className={'goal-status ' + row.effectiveStatus}>{statuses[row.effectiveStatus]}</span></div>
          <p>Target date <time>{row.targetDate}</time></p>
          <strong>{money(row.allocatedSavings)} of {money(row.targetAmount)} · {row.progressPercentage}%</strong>
          <progress aria-label={row.name + ' progress'} max={100} value={Math.min(100, Number(row.progressPercentage))} />
        </article>)}</div>
      </>}
  </section>
}
