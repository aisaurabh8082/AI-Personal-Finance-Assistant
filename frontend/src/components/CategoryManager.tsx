import type { MutationHandler } from '../hooks/useTransactions'
import { useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { CategoryIcon } from './FinancePanels'
import { Dialog, AddTransactionModal } from './TransactionDialogs'
import { useCategories, type Categories } from '../hooks/useCategories'
import type { Category } from '../validations/transaction'

const icons = ['tag', 'home', 'shopping-cart', 'car', 'wallet'] as const
const schema = z.object({
  name: z.string().trim().min(2, 'Enter at least two characters.').max(50, 'Use 50 characters or fewer.'),
  type: z.enum(['EXPENSE', 'INCOME']),
  icon: z.enum(icons),
  color: z.string().regex(/^#[\da-f]{6}$/i, 'Select a color.'),
})
type Values = z.infer<typeof schema>
type Action = { kind: 'add' } | { kind: 'edit' | 'archive' | 'restore', row: Category }

function CategoryForm({ action, type, submit, cancel, busy, error }: {
  action: Action, type: Category['type'], submit: (input: Values) => Promise<boolean | undefined>,
  cancel: () => void, busy: boolean, error: React.ReactNode
}) {
  const row = action.kind === 'edit' ? action.row : undefined
  const color = row?.color?.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') ?? '#087956'
  const { register, handleSubmit, control, setError, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: row?.name ?? '', type, color, icon: icons.find(i => i === row?.icon) ?? 'tag' },
  })
  const preview = useWatch({ control })
  return <Dialog title={row ? 'Edit Category' : 'Add Category'} close={cancel}>
    <form className="tx-form" onSubmit={handleSubmit(async values => {
      if (await submit(values) === false) setError('name', { message: 'This category name already exists for this type.' })
    })}>
      <label>Category name<input {...register('name')} /></label>
      {errors.name && <span role="alert">{errors.name.message}</span>}
      <label>Transaction type<select {...register('type')} disabled={!!row}>
        <option value="EXPENSE">Expense</option><option value="INCOME">Income</option>
      </select></label>
      <label>Icon<select {...register('icon')}>{icons.map(icon => <option key={icon}>{icon}</option>)}</select></label>
      <label>Color<input type="color" {...register('color')} /></label>
      <strong className="category-preview"><span style={{ color: preview.color }}><CategoryIcon name={preview.icon} /></span>
        {preview.name || 'Category preview'}</strong>
      {error}<div className="actions"><button type="button" disabled={busy} onClick={cancel}>Cancel</button>
        <button className="add" disabled={busy}>Save</button></div>
    </form>
  </Dialog>
}

export function CategoryManager({ store }: { store: Categories }) {
  const [type, setType] = useState<Category['type']>('EXPENSE')
  const [archived, showArchived] = useState(false)
  const [action, setAction] = useState<Action>()
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const rows = store.rows.filter(row => row.type === type && (archived || !row.isArchived))
  function cancel() {
    if (!lock.current) { setAction(undefined); setFailed(false) }
  }
  async function submit(values?: Values) {
    if (!action || lock.current) return
    lock.current = true
    setBusy(true)
    setFailed(false)
    setMessage('')
    try {
      let path = ''
      let body: object = values ?? {}
      if (action.kind !== 'add') {
        path = '/' + action.row.id
        if (action.kind !== 'edit') path += '/' + action.kind
        else if (values) {
          body = { name: values.name, ...(values.icon !== (action.row.icon ?? 'tag') && { icon: values.icon }),
            ...(values.color !== (action.row.color ?? '#087956') && { color: values.color }) }
        }
      }
      if (!await store.save(path, body)) return false
      if (values) setType(values.type)
      setMessage({ add: 'Category added.', edit: 'Category updated.', archive: 'Category archived.', restore: 'Category restored.' }[action.kind])
      setAction(undefined)
      return true
    } catch {
      setFailed(true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const error = failed && <p role="alert">Could not save changes. Please try again.</p>
  const confirm = action?.kind === 'archive' || action?.kind === 'restore'
  return <Dialog title="Manage Categories" close={() => store.manage(false)}>
    <div className="category-tools">
      {(['EXPENSE', 'INCOME'] as const).map(t => <button key={t} aria-pressed={type === t}
        onClick={() => setType(t)}>{t === 'EXPENSE' ? 'Expense' : 'Income'}</button>)}
      <button className="add" onClick={() => setAction({ kind: 'add' })}>Add Category</button>
    </div>
    <label><input type="checkbox" checked={archived} onChange={e => showArchived(e.target.checked)} />Show archived categories</label>
    <p role="status">{message}</p>
    {store.status === 'loading' ? <p>Loading categories…</p> : store.status === 'error'
      ? <p role="alert">Could not load categories.<button onClick={store.refresh}>Retry</button></p>
      : !rows.length ? <p>No categories available.</p> : rows.map(row =>
        <div className="category-line" key={row.id}>
          <span style={{ color: row.color ?? '#087956' }}><CategoryIcon name={row.icon} /></span>
          <strong>{row.name}{row.isArchived && ' (archived)'}</strong>
          <button onClick={() => setAction({ kind: 'edit', row })}>Edit</button>
          <button onClick={() => setAction({ kind: row.isArchived ? 'restore' : 'archive', row })}>
            {row.isArchived ? 'Restore' : 'Archive'}</button>
        </div>)}
    {action && (confirm ? <Dialog title={action.kind === 'archive' ? 'Archive category?' : 'Restore category?'} close={cancel}>
      <strong>{action.row.name}</strong><p>Existing transaction history will remain available.</p>
      {error}
      <div className="actions"><button disabled={busy} onClick={cancel}>Cancel</button>
        <button className="add" disabled={busy} onClick={() => void submit()}>{action.kind === 'archive' ? 'Archive' : 'Restore'}</button></div>
    </Dialog> : <CategoryForm {...{ action, type, submit, cancel, busy }} error={error} />)}
  </Dialog>
}

export function DashboardTransaction({ close, onResult, refresh }: { close: () => void, onResult: MutationHandler, refresh: () => void }) {
  const store = useCategories(refresh)
  return <>
    <AddTransactionModal onResult={onResult} categories={store.rows} store={store} close={close} />
    {store.managing && <CategoryManager store={store} />}
  </>
}
