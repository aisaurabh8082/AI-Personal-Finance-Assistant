import { z } from 'zod'
import type { TransactionQuery } from '../hooks/useTransactionFilters'
import { apiRequest } from './api'
import type { TransactionInput } from '../validations/transaction'

const direction = z.enum(['INCOME', 'EXPENSE'])
const category = z.object({
  id: z.uuid(), name: z.string(), type: direction, isArchived: z.boolean(),
  icon: z.string().nullable(), color: z.string().nullable(),
})
const amount = z.string().regex(/^\d+\.\d{2}$/)
const transaction = z.object({
  id: z.uuid(), categoryId: z.uuid(), category, type: direction, description: z.string(),
  amount, notes: z.string().nullable(), transactionDate: z.iso.date(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).refine(t => t.category.id === t.categoryId && t.category.type === t.type)
const period = { month: z.string().optional(), startDate: z.iso.date().optional(), endDate: z.iso.date().optional() }
const list = z.object({
  ...period, transactions: transaction.array(),
  pagination: z.object({
    currentPage: z.int().positive(), pageSize: z.int().positive(), totalRecords: z.int().nonnegative(),
    totalPages: z.int().nonnegative(), hasNextPage: z.boolean(), hasPreviousPage: z.boolean(),
  }),
})
export type Pagination = z.infer<typeof list>['pagination']
const summary = z.object({
  ...period, currency: z.literal('INR'), totalIncome: amount, totalExpenses: amount,
  netCashFlow: z.string().regex(/^-?\d+\.\d{2}$/), transactionCount: z.int().nonnegative(),
})

export type TransactionType = z.infer<typeof direction>
export type TransactionCategory = z.infer<typeof category>
export type Transaction = z.infer<typeof transaction>
export type TransactionListResponse = z.infer<typeof list>
export type TransactionSummary = z.infer<typeof summary>
export type CreateTransactionRequest = TransactionInput
export type UpdateTransactionRequest = Partial<Omit<TransactionInput, 'notes'>> & { notes?: string | null }
export type TransactionApiResponse<T> = { status: 'success', data: T }

const messages: Record<number, string> = {
  400: 'Check the transaction details and selected category.',
  401: 'Your session has expired.',
  403: 'The server rejected this request. Check your access.',
  404: 'This transaction is no longer available.',
  409: 'The transaction changed. Refresh before trying again.',
  429: 'Too many requests. Please wait before trying again.',
}

export class TransactionApiError extends Error {
  status: number
  fields: Record<string, string[]>
  constructor(status: number, fields: Record<string, string[]> = {}) {
    super(messages[status] ?? (status ? 'The server could not complete the request.' : 'Could not connect. Check your connection.'))
    this.status = status
    this.fields = fields
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, method = 'GET', body?: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000)
  try {
    const response = await apiRequest('/api/transactions' + path, {
      credentials: 'include', cache: 'no-store', method,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    if (!response.ok) {
      const error = response.status === 400 ? await response.json().catch(() => null) : null
      const fields = z.record(z.string(), z.string().array()).safeParse(error?.errors)
      throw new TransactionApiError(response.status, fields.data)
    }
    const result = z.object({ status: z.literal('success'), data: schema }).safeParse(await response.json())
    if (!result.success) throw new TransactionApiError(502)
    return result.data.data as T
  } catch (error) {
    if (error instanceof TransactionApiError) throw error
    throw new TransactionApiError(0)
  }
}

export function transactionParams({ period, ...filters }: TransactionQuery) {
  const params = new URLSearchParams(period)
  for (const [key, value] of Object.entries(filters)) {
    if (value !== '' && value !== undefined) params.set(key, String(value))
  }
  return params.toString()
}

function matchesPeriod(params: URLSearchParams, data: TransactionSummary | TransactionListResponse) {
  return (data.month ?? null) === params.get('month') && (data.startDate ?? null) === params.get('startDate')
    && (data.endDate ?? null) === params.get('endDate')
}

export function getTransactions(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams(query)
  return request('?' + query, list.refine(data =>
    matchesPeriod(params, data) && data.pagination.currentPage === Number(params.get('page'))
    && data.pagination.pageSize === Number(params.get('limit'))
    && data.transactions.every(row => data.month ? row.transactionDate.startsWith(data.month + '-')
      : row.transactionDate >= data.startDate! && row.transactionDate <= data.endDate!)), 'GET', undefined, signal)
}

export function getTransactionSummary(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams(query)
  return request('/summary?' + query, summary.refine(data => matchesPeriod(params, data)), 'GET', undefined, signal)
}

const single = (id?: string) => z.object({ transaction: transaction.refine(t => !id || t.id === id) })
export async function getTransactionById(id: string, signal?: AbortSignal) {
  return (await request('/' + encodeURIComponent(id), single(id), 'GET', undefined, signal)).transaction
}
export async function createTransaction(payload: CreateTransactionRequest) {
  return (await request('', single(), 'POST', payload)).transaction
}
export async function updateTransaction(id: string, payload: UpdateTransactionRequest) {
  return (await request('/' + encodeURIComponent(id), single(id), 'PATCH', payload)).transaction
}
export function deleteTransaction(id: string) {
  return request('/' + encodeURIComponent(id), z.object({ id: z.literal(id) }), 'DELETE', {})
}
