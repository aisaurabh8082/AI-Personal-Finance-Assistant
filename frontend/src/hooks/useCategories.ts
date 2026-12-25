import { useEffect, useState } from 'react'
import { z } from 'zod'
import { apiRequest } from '../services/api'
import { useAuth } from './useAuth'

const category = z.object({
  id: z.uuid(), type: z.enum(['INCOME', 'EXPENSE']), name: z.string(),
  icon: z.string().nullable(), color: z.string().nullable(), isArchived: z.boolean(),
})
const response = z.object({ status: z.literal('success'), data: z.object({ categories: category.array() }) })
const saved = z.object({ status: z.literal('success'), data: z.object({ category }) })

export function useCategories(onChange?: () => void) {
  const { verifySession } = useAuth()
  const [rows, setRows] = useState<z.infer<typeof category>[]>([])
  const [revision, setRevision] = useState(0)
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [managing, manage] = useState(false)
  function refresh() {
    setStatus('loading')
    setRevision(n => n + 1)
  }
  useEffect(() => {
    const abort = new AbortController()
    async function load() {
      try {
        const res = await apiRequest('/api/categories?includeArchived=true', {
          credentials: 'include', cache: 'no-store', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
        })
        if (res.status === 401) void verifySession()
        if (!res.ok) throw Error()
        const data = response.parse(await res.json())
        if (!abort.signal.aborted) {
          setRows(data.data.categories)
          setStatus('ready')
        }
      } catch {
        if (!abort.signal.aborted) setStatus('error')
      }
    }
    void load()
    return () => abort.abort()
  }, [revision, verifySession])

  async function save(path: string, body: object) {
    const res = await apiRequest('/api/categories' + path, {
      method: path ? 'PATCH' : 'POST', credentials: 'include', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    if (res.status === 401) void verifySession()
    if (res.status === 409) return false
    if (!res.ok) throw Error()
    saved.parse(await res.json())
    refresh()
    onChange?.()
    return true
  }
  return { rows, status, refresh, save, managing, manage }
}
export type Categories = ReturnType<typeof useCategories>
