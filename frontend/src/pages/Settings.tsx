import { useRef, useState } from 'react'
import { Bell, Volume2 } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { useNotifications } from '../hooks/useNotifications'
import { defaults, type Preferences } from '../services/notification.service'

const previews = [
  ['APPROACHING_LIMIT', 'Preview warning'],
  ['LIMIT_REACHED', 'Preview limit reached'],
  ['EXCEEDED', 'Preview critical'],
] as const

function PreferenceForm({ initial }: { initial: Preferences }) {
  const { save, availability, activate, preview } = useNotifications()
  const [values, set] = useState(initial)
  const [busy, pending] = useState(false)
  const [notice, message] = useState('')
  const [error, fail] = useState('')
  const lock = useRef(false)
  function change(updates: Partial<Preferences>) {
    set(old => ({ ...old, ...updates }))
    message('')
    fail('')
  }
  function toggle(key: Exclude<keyof Preferences, 'volume'>, label: string) {
    return <label className="preference-row">{label}
      <input type="checkbox" checked={values[key]} onChange={event => {
        change({ [key]: event.target.checked })
        if (key === 'soundEnabled' && event.target.checked) void activate()
      }} />
    </label>
  }
  const supported = availability !== 'unsupported'
  return <form className="panel preferences" onSubmit={async event => {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    pending(true)
    fail('')
    message('')
    try {
      await save(values)
      message('Notification preferences saved.')
    } catch (reason) { fail((reason as Error).message) }
    finally { pending(false); lock.current = false }
  }}>
    <h2><Bell /> Notification Preferences</h2>
    <p>Choose how to hear about spending limits and financial goals. Budget cards and the bell always stay visible.</p>
    <fieldset disabled={busy}>
      {toggle('toastEnabled', 'Enable toast notifications')}
      {toggle('soundEnabled', 'Enable sound alerts')}
      <fieldset disabled={!values.soundEnabled}>
        {toggle('warningSoundEnabled', 'Enable warning sound')}
        {toggle('criticalSoundEnabled', 'Enable critical sound')}
        <small>Critical sound applies to budget limits, urgent deadlines and allocation shortfalls.</small>
        <label className="preference-row" htmlFor="volume">Volume <b>{values.volume}%</b></label>
        <input id="volume" type="range" min="0" max="100" step="1" value={values.volume}
          aria-valuetext={values.volume + '%'} onChange={event => change({ volume: event.target.valueAsNumber })} />
        <div className="actions">{previews.map(([kind, label]) =>
          <button key={kind} type="button" disabled={!supported || !values.volume}
            onClick={() => preview(kind, values.volume)}><Volume2 />{label}</button>)}</div>
        {values.soundEnabled && <div role="status">
          {!supported ? 'This browser does not support Web Audio.' : !values.volume ? 'Volume is muted.'
            : availability === 'ready' ? 'Sound activated in this tab.' : <>
              {availability === 'failed' ? 'Audio could not start. Check browser permissions.' : 'Activate audio in this tab to hear alerts.'}
              <button type="button" onClick={() => void activate()}>Activate sound</button>
            </>}
        </div>}
      </fieldset>
      <h3>Financial Goal Notifications</h3>
      {toggle('goalMilestoneNotificationsEnabled', 'Milestone celebrations')}
      {toggle('goalDeadlineNotificationsEnabled', 'Deadline reminders')}
      {toggle('goalShortfallNotificationsEnabled', 'Allocation shortfall alerts')}
      <fieldset disabled={!values.soundEnabled}>
        {toggle('goalMilestoneSoundEnabled', 'Milestone sound')}
        {toggle('goalDeadlineSoundEnabled', 'Deadline sound')}
      </fieldset>
      <div className="actions">
        <button className="add">{busy ? 'Saving...' : 'Save Preferences'}</button>
        <button type="button" onClick={() => { change(defaults); message('Defaults restored. Save to apply them.') }}>Reset Defaults</button>
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status" className="tx-notice">{notice}</p>}
  </form>
}

export default function Settings() {
  const { prefs, error, retry } = useNotifications()
  return <DashboardLayout title="Settings">
    {prefs ? <PreferenceForm initial={prefs} /> : error
      ? <div className="panel" role="alert">{error}<button onClick={retry}>Retry</button></div>
      : <p role="status">Loading notification preferences...</p>}
  </DashboardLayout>
}
