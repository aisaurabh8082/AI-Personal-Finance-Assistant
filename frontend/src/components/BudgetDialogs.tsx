import { useState } from 'react'
import { useBudgets, useBudgetMutations, type Saved } from '../hooks/useBudgets'
import * as api from '../services/budget.service'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useCategories, type Categories } from '../hooks/useCategories'
import { budgetSchema, budgetName, type Budget } from '../validations/budget'
import { Dialog } from './TransactionDialogs'
import { money, monthKey } from './finance'

type Close = { close: () => void, saved: Saved }
type Page = ReturnType<typeof useBudgets>
type Existing = Close & { item: Budget }
type Choices = Pick<Categories, 'rows' | 'status' | 'refresh'>

function CategoryState({ status, refresh, empty }: Pick<Choices, 'status' | 'refresh'> & { empty: boolean }) {
  if (status === 'loading') return <p role="status">Loading categories...</p>
  if (status === 'error') return <div role="alert">Could not load categories.<button type="button" onClick={refresh}>Retry</button></div>
  return empty ? <p role="status">No active expense categories. Add or restore one in Manage Categories.</p> : null
}

type FormProps = { month: string, item?: Budget, store?: Choices, page?: Page, currentPage?: Page, close: () => void,
  mutation: ReturnType<typeof useBudgetMutations> }

export function BudgetForm({ month, item, store, close, mutation, page, currentPage }: FormProps) {
  const [current] = useState(() => monthKey(new Date()))
  const choices = item?.category ? [item.category] : (store?.rows ?? []).filter(c => c.type === 'EXPENSE' && !c.isArchived)
  const schema = budgetSchema(current, choices)
  const { register, setError, handleSubmit, control, setValue, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema), mode: 'onTouched',
    defaultValues: { month, type: item?.category || page?.data?.overallBudget ? 'category' : 'overall', categoryId: item?.category?.id ?? '', amount: item?.amount ?? '' },
  })
  const category = useWatch({ control, name: 'type' }) === 'category'
  const selected = useWatch({ control, name: 'month' })
  const categoryId = useWatch({ control, name: 'categoryId' })
  const other = useBudgets(!item && selected !== month && selected !== current && schema.shape.month.safeParse(selected).success ? selected : '')
  const source = selected === month ? page : selected === current ? currentPage : other
  const existing = source?.data
  const assigned = (id: string) => existing?.categoryBudgets.some(row => row.categoryId === id)
  const duplicate = !item && (category ? assigned(categoryId) : existing?.overallBudget)
  const { busy, uncertain } = mutation
  const blocked = busy || uncertain || !!duplicate || (!item && (source?.loading || source?.refreshing || !!source?.error ||
    (category && (store?.status !== 'ready' || !choices.length))))
  async function submit(values: z.infer<typeof schema>) {
    if (blocked || (!item && !existing)) return
    const { amount, month, categoryId } = values
    const fields = await mutation.run(month, item ? 'updated' : 'created', () => {
      if (item) return item.category ? api.updateCategoryBudget(item.id, { amount }) : api.updateMonthlyBudget(item.id, { amount })
      return values.type === 'category' ? api.createCategoryBudget({ amount, month, categoryId }) : api.createMonthlyBudget({ month, amount })
    })
    for (const key of ['amount', 'categoryId', 'month'] as const) {
      if (fields?.[key]?.[0]) setError(key, { message: fields[key][0] })
    }
  }
  function field(key: 'month' | 'categoryId' | 'amount') {
    return { ...register(key), 'aria-invalid': !!errors[key], 'aria-describedby': 'budget-' + key }
  }
  function error(key: 'month' | 'categoryId' | 'amount') {
    return <span id={'budget-' + key} role="alert">{errors[key]?.message}</span>
  }
  return <form className="tx-form" noValidate onSubmit={handleSubmit(submit)}>
    <fieldset className="tx-inputs" disabled={busy || uncertain}>
    {item ? <strong>{budgetName(item)} &middot; {item.month}</strong> : <>
      <label>Budget type<select {...register('type', { onChange: () => setValue('categoryId', '', { shouldValidate: true }) })}>
        <option value="overall">Overall monthly budget</option><option value="category">Category budget</option>
      </select></label>
      <label>Month<input type="month" min="0001-01" max={current} {...field('month')} /></label>
      {error('month')}
      {category && store && <>
        <label>Expense category<select {...field('categoryId')} disabled={blocked}>
          <option value="">Choose an expense category</option>
          {choices.map(c => <option value={c.id} key={c.id} disabled={assigned(c.id)}>{c.name}{assigned(c.id) && ' (budget set)'}</option>)}
        </select></label>
        <CategoryState {...store} empty={!choices.length} />
        {error('categoryId')}
      </>}
    </>}
    <label>Budget amount (INR)<input inputMode="decimal" placeholder="0.00" {...field('amount')} /></label>
    {error('amount')}
    </fieldset>
    {!item && source?.loading && <p role="status">Checking budgets...</p>}
    {!item && source?.error && <div role="alert">{source.error}<button type="button" onClick={source.refresh}>Retry</button></div>}
    {duplicate && <p>Budget already set for {selected}. Use Edit Budget to change the limit.</p>}
    {mutation.error && <p role="alert">{mutation.error}</p>}
    <div className="actions"><button type="button" disabled={busy} onClick={close}>Cancel</button>
      <button className="add" disabled={blocked}>{busy ? (item ? 'Updating...' : 'Saving...') : item ? 'Update Budget' : 'Save Budget'}</button>
    </div>
  </form>
}

export function SetBudgetModal({ month, close, saved, page, currentPage }: Close & { month: string, page: Page, currentPage: Page }) {
  const store = useCategories()
  const mutation = useBudgetMutations(saved)
  return <Dialog title="Set Budget" close={close} busy={mutation.busy}>
    <BudgetForm month={month} store={store} close={close} page={page} currentPage={currentPage} mutation={mutation} />
  </Dialog>
}

export function EditBudgetModal({ item, close, saved }: Existing) {
  const mutation = useBudgetMutations(saved)
  return <Dialog title="Edit Budget" close={close} busy={mutation.busy}>
    <BudgetForm month={item.month} item={item} close={close} mutation={mutation} />
  </Dialog>
}

export function DeleteBudgetDialog({ item, close, saved }: Existing) {
  const { busy, uncertain, error, run } = useBudgetMutations(saved)
  const remove = () => run(item.month, 'deleted', () => item.category ? api.deleteCategoryBudget(item.id) : api.deleteMonthlyBudget(item.id))
  return <Dialog title="Delete Budget" close={close} busy={busy}>
    <p>Delete {budgetName(item)} for {item.month} ({money(item.amount)})?</p>
    <p>Deleting a budget does not delete its associated financial transactions.</p>
    {error && <p role="alert">{error}</p>}
    <div className="actions"><button disabled={busy} onClick={close}>Cancel</button>
      <button className="tx-danger" disabled={busy || uncertain} onClick={remove}>{busy ? 'Deleting...' : 'Confirm deletion'}</button></div>
  </Dialog>
}
