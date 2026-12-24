export function DashboardSkeleton() {
  return <div className="dashboard-loading" role="status" aria-label="Loading dashboard">
    <div className="metrics">{Array.from({ length: 4 }, (_, i) => <div key={i} className="panel metric" />)}</div>
    <div className="finance-grid">{Array.from({ length: 4 }, (_, i) => <div key={i} className="panel" />)}</div>
  </div>
}

export function DashboardError({ message, retry }: { message: string, retry: () => void }) {
  return <section className="panel empty" role="alert">
    <h3>Couldn’t load your dashboard</h3><p>{message}</p>
    <button onClick={retry}>Retry</button>
  </section>
}
