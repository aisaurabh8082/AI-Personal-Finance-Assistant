import { useTransactionMutations, type MutationHandler } from '../hooks/useTransactions'
import { createTransaction, updateTransaction, deleteTransaction, type UpdateTransactionRequest } from '../services/transaction.service'
import type { Categories } from '../hooks/useCategories'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { today, transactionSchema, type Category, type Transaction, type TransactionInput } from '../validations/transaction'
import { money } from './finance'
import '../styles/transactions.css'

interface ModalProps {
  close: () => void
  onResult: MutationHandler
}
interface FormProps extends ModalProps {
  categories: Category[]
  store?: Categories
  transaction?: Transaction
}

export function Dialog({ title, close, children, busy }: { close: () => void, busy?: boolean, title: string, children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="tx-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="panel-heading"><h2>{title}</h2>
      <button disabled={busy} aria-label="Close" onClick={close}><X /></button>
    </div>
    {children}
  </dialog>
}

export function TransactionForm({ categories, transaction, close, store, mutation }: FormProps & { mutation: ReturnType<typeof useTransactionMutations> }) {
  const schema = transactionSchema(categories, transaction?.categoryId)
  const { register, control, handleSubmit, setError, setValue, formState: { errors } } = useForm<TransactionInput>({
    mode: 'onTouched',
    resolver: zodResolver(schema),
    defaultValues: transaction ? { ...transaction, notes: transaction.notes ?? '' } : { type: 'EXPENSE', transactionDate: today(), categoryId: '' },
  })
  const values = useWatch({ control })
  const { type, categoryId: selected } = values
  const choices = categories.filter(c => c.type === type && (!c.isArchived || c.id === transaction?.categoryId))
  const available = !store || store.status === 'ready'
  const valid = choices.some(c => c.id === selected)
  useEffect(() => {
    if (available && selected && !valid) setValue('categoryId', '')
  }, [available, selected, valid, setValue])
  function field(key: keyof TransactionInput) {
    return { ...register(key), 'aria-invalid': !!errors[key], 'aria-describedby': key + '-error' }
  }
  function error(key: keyof TransactionInput) {
    return <span role="alert" id={key + '-error'}>{errors[key]?.message}</span>
  }
  const { busy, uncertain } = mutation
  async function submit(values: TransactionInput) {
    const patch: UpdateTransactionRequest = {}
    if (transaction) {
      if (values.type !== transaction.type) patch.type = values.type
      if (values.amount !== transaction.amount) patch.amount = values.amount
      if (values.description !== transaction.description) patch.description = values.description
      if (values.categoryId !== transaction.categoryId) patch.categoryId = values.categoryId
      if (values.transactionDate !== transaction.transactionDate) patch.transactionDate = values.transactionDate
      if (values.notes !== (transaction.notes ?? '')) patch.notes = values.notes || null
      if (!Object.keys(patch).length) {
        setError('root', { message: 'Make a change before updating.' })
        return
      }
    }
    const fields = await mutation.run(async () => {
      const row = transaction ? await updateTransaction(transaction.id, patch) : await createTransaction(values)
      return { saved: true, id: row.id, message: transaction ? 'Transaction updated.' : 'Transaction created.', month: row.transactionDate.slice(0, 7) }
    }, values.transactionDate.slice(0, 7))
    if (fields?.categoryId) store?.refresh()
    for (const key of ['amount', 'description', 'categoryId', 'transactionDate', 'notes', 'type'] as const) {
      const message = fields?.[key]?.[0]
      if (message) setError(key, { message })
    }
  }
  return <form className="tx-form" noValidate onSubmit={handleSubmit(submit, () =>
    setError('root', { message: 'Check the highlighted fields.' }))}>
    <fieldset className="tx-inputs" disabled={busy}>
      <fieldset aria-label="Transaction type">
        {(['EXPENSE', 'INCOME'] as const).map(value => <label key={value}>
          <input type="radio" value={value} {...register('type', {
            onChange: () => setValue('categoryId', '', { shouldValidate: true }),
          })} />{value === 'INCOME' ? 'Income' : 'Expense'}
        </label>)}
      </fieldset>
      {error('type')}
      <label>Amount (₹)<input inputMode="decimal" placeholder="0.00" {...field('amount')} />{error('amount')}</label>
      <label>Description<input placeholder="What was this for?" {...field('description')} />{error('description')}</label>
      <label>Category<select value={selected ?? ''} {...field('categoryId')} disabled={!available || !choices.length}>
        <option value="">{!available ? store?.status === 'loading' ? 'Loading categories...' : 'Categories unavailable' : choices.length ? 'Choose a category' : 'No active categories'}</option>
        {choices.map(c => <option key={c.id} value={c.id}>{c.name}{c.isArchived && ' (archived)'}</option>)}
      </select>{choices.length > 0 && error('categoryId')}</label>
      {store && <div className="category-tools">
        {store.status === 'error' && <button type="button" onClick={store.refresh}>Retry</button>}
        <button type="button" onClick={() => store.manage(true)}>Manage Categories</button>
      </div>}
      <label>Transaction date<input type="date" max={today()} {...field('transactionDate')} />{error('transactionDate')}</label>
      <label>Notes (optional)<textarea rows={2} {...field('notes')} />{error('notes')}</label>
    </fieldset>
    {(errors.root || mutation.error) && <p role="alert">{errors.root?.message || mutation.error}</p>}
    <div className="actions"><button type="button" disabled={busy} onClick={close}>Cancel</button>
      <button disabled={busy || uncertain || !available || !choices.length || (!transaction && !schema.safeParse(values).success)} className="add">
        {busy ? 'Saving...' : transaction ? 'Update Transaction' : 'Save Transaction'}</button>
    </div>
  </form>
}

function FormDialog(props: FormProps) {
  const mutation = useTransactionMutations(props.onResult)
  return <Dialog title={props.transaction ? 'Edit Transaction' : 'Add Transaction'} close={props.close} busy={mutation.busy}>
    <TransactionForm {...props} mutation={mutation} />
  </Dialog>
}

export function AddTransactionModal(props: Omit<FormProps, 'transaction'>) {
  return <FormDialog {...props} />
}

export function EditTransactionModal(props: FormProps & { transaction: Transaction }) {
  return <FormDialog {...props} />
}

export function DeleteTransactionDialog({ transaction, close, onResult }: ModalProps & { transaction: Transaction }) {
  const mutation = useTransactionMutations(onResult)
  function remove() {
    void mutation.run(async () => {
      await deleteTransaction(transaction.id)
      return { saved: true, message: 'Transaction deleted.' }
    }, transaction.transactionDate.slice(0, 7))
  }
  return <Dialog title="Delete transaction?" close={close} busy={mutation.busy}>
    <strong>{transaction.description} {'\u00b7'} {money(transaction.amount)}</strong>
    <p>Deletion is permanent and cannot be undone.</p>
    {mutation.error && <p role="alert">{mutation.error}</p>}
    <div className="actions"><button disabled={mutation.busy} onClick={close}>Cancel</button>
      <button disabled={mutation.busy || mutation.uncertain} className="tx-danger" onClick={remove}>
        {mutation.busy ? 'Deleting...' : 'Delete'}</button></div>
  </Dialog>
}
