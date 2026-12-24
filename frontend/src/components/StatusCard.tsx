import './StatusCard.css'

export type StatusCardState = 'online' | 'loading' | 'error'

interface StatusCardProps {
  title: string
  state: StatusCardState
  description: string
}

const stateLabels: Record<StatusCardState, string> = {
  online: 'Operational',
  loading: 'Checking',
  error: 'Unavailable',
}

function StatusCard({ title, state, description }: StatusCardProps) {
  return (
    <article className={`status-card status-card--${state}`}>
      <div className="status-card-heading">
        <h2>{title}</h2>
        <span className="status-label">
          <span className="status-indicator" aria-hidden="true" />
          {stateLabels[state]}
        </span>
      </div>
      <p>{description}</p>
    </article>
  )
}

export default StatusCard
