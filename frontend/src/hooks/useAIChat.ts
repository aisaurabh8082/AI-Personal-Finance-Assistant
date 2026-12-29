import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from './useAuth'
import { ChatApiError, chatApi } from '../services/chat'
import { SessionExpired } from '../services/auth'
import type { ChatMessage, ChatStatus, Conversation } from '../types/ai-chat'

const HISTORY_PAGE_SIZE = 20
const MESSAGE_PAGE_SIZE = 50

function messageError(error: unknown) {
  if (error instanceof ChatApiError) return error.message
  if (error instanceof SessionExpired) return 'Your session expired. Sign in again to continue.'
  return 'The chat service could not complete the request. Please try again.'
}

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(existing.map(message => [message.id, message]))
  incoming.forEach(message => messages.set(message.id, message))
  return [...messages.values()].sort((a, b) => a.sequence - b.sequence)
}

function scopedSignal(controller: AbortController, owner: AbortController | null) {
  return owner ? AbortSignal.any([controller.signal, owner.signal]) : controller.signal
}

export function useAIChat() {
  const { session, verifySession } = useAuth()
  const userId = session.status === 'authenticated' ? session.user.id : null
  const [chats, setChats] = useState<Conversation[]>([])
  const [active, setActive] = useState<Conversation | null>(null)
  const [query, setQuery] = useState('')
  const [input, setInput] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<ChatStatus | null>(null)
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [messagePage, setMessagePage] = useState(1)
  const [messageTotal, setMessageTotal] = useState(0)
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [consentBusy, setConsentBusy] = useState(false)
  const [consentChoice, setConsentChoice] = useState<boolean | null>(null)
  const ownerRevision = useRef(0)
  const ownerController = useRef<AbortController | null>(null)
  const historyController = useRef<AbortController | null>(null)
  const messageController = useRef<AbortController | null>(null)
  const selectionRevision = useRef(0)
  const historyRequestRevision = useRef(0)
  const sending = useRef(false)
  const activeId = active?.id ?? null
  const limit = status?.messageLimit ?? 2000
  const busy = pending !== null
  const canSend = Boolean(input.trim()) && input.length <= limit && !busy
    && status?.available === true && status.remainingGenerations > 0
  const consented = consentChoice ?? status?.consented ?? false

  const updateConversation = useCallback((id: string, update: (conversation: Conversation) => Conversation) => {
    setChats(old => old.map(chat => chat.id === id ? update(chat) : chat))
    setActive(old => old?.id === id ? update(old) : old)
  }, [])

  const loadHistory = useCallback(async (page: number, append = false) => {
    if (!userId) return
    const requestRevision = ++historyRequestRevision.current
    const owner = ownerRevision.current
    historyController.current?.abort()
    const controller = new AbortController()
    const signal = scopedSignal(controller, ownerController.current)
    historyController.current = controller
    setHistoryLoading(true)
    try {
      const result = await chatApi.listConversations({
        page, pageSize: HISTORY_PAGE_SIZE, ...(query.trim() && { search: query.trim() }),
      }, signal)
      if (signal.aborted || owner !== ownerRevision.current
        || requestRevision !== historyRequestRevision.current) return
      setChats(old => {
        const values = append ? [...old, ...result.items] : result.items
        return [...new Map(values.map(chat => [chat.id, chat])).values()]
      })
      setHistoryTotal(result.total)
      setHistoryPage(result.page)
    } catch (reason) {
      if (!signal.aborted && owner === ownerRevision.current) {
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
    } finally {
      if (owner === ownerRevision.current && requestRevision === historyRequestRevision.current) {
        setHistoryLoading(false)
      }
    }
  }, [query, userId, verifySession])

  useEffect(() => {
    const owner = ++ownerRevision.current
    if (!userId) return
    const controller = new AbortController()
    ownerController.current = controller
    void chatApi.getStatus(controller.signal).then(result => {
      if (!controller.signal.aborted && owner === ownerRevision.current) setStatus(result)
    }).catch(reason => {
      if (!controller.signal.aborted && owner === ownerRevision.current) {
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
    })
    return () => {
      controller.abort()
      if (ownerController.current === controller) ownerController.current = null
    }
  }, [userId, verifySession])

  useEffect(() => {
    if (!userId) return
    const timer = window.setTimeout(() => { void loadHistory(1) }, query ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [loadHistory, query, userId])

  const select = useCallback((id: string | null) => {
    const selection = ++selectionRevision.current
    messageController.current?.abort()
    setActive(id ? chats.find(chat => chat.id === id) ?? null : null)
    setInput('')
    setError('')
    if (!id) setQuery('')
    setMessagePage(1)
    setMessageTotal(0)
    if (!id || !userId) {
      setMessagesLoading(false)
      return
    }
    const owner = ownerRevision.current
    const controller = new AbortController()
    const signal = scopedSignal(controller, ownerController.current)
    messageController.current = controller
    setMessagesLoading(true)
    void (async () => {
      try {
        const [conversation, firstPage] = await Promise.all([
          chatApi.getConversation(id, signal),
          chatApi.getMessages(id, { page: 1, pageSize: MESSAGE_PAGE_SIZE }, signal),
        ])
        const latestPage = Math.max(1, Math.ceil(firstPage.total / MESSAGE_PAGE_SIZE))
        const page = latestPage === 1 ? firstPage
          : await chatApi.getMessages(id, { page: latestPage, pageSize: MESSAGE_PAGE_SIZE }, signal)
        if (signal.aborted || owner !== ownerRevision.current || selection !== selectionRevision.current) return
        setChats(old => old.map(chat => chat.id === id ? { ...conversation, messages: page.items } : chat))
        setActive({ ...conversation, messages: page.items })
        setMessagePage(page.page)
        setMessageTotal(page.total)
      } catch (reason) {
        if (!signal.aborted && owner === ownerRevision.current
          && selection === selectionRevision.current) {
          setError(messageError(reason))
          if (reason instanceof SessionExpired) void verifySession()
        }
      } finally {
        if (owner === ownerRevision.current && selection === selectionRevision.current) {
          setMessagesLoading(false)
        }
      }
    })()
  }, [chats, userId, verifySession])

  const refreshMessages = useCallback(async (conversationId: string, owner: number) => {
    const controller = new AbortController()
    const signal = scopedSignal(controller, ownerController.current)
    const result = await chatApi.getMessages(conversationId, {
      page: Math.max(1, Math.ceil(messageTotal / MESSAGE_PAGE_SIZE)), pageSize: MESSAGE_PAGE_SIZE,
    }, signal)
    if (signal.aborted || owner !== ownerRevision.current) return
    updateConversation(conversationId, chat => ({ ...chat, messages: result.items }))
    setMessagePage(result.page)
    setMessageTotal(result.total)
  }, [messageTotal, updateConversation])

  const send = useCallback(async () => {
    const text = input.trim()
    if (!userId || !text || text.length > limit || busy || sending.current
      || !status?.available || status.remainingGenerations <= 0) return
    const owner = ownerRevision.current
    const ownerSignal = ownerController.current?.signal
    sending.current = true
    setError('')
    let conversation = active
    try {
      if (!conversation) {
        conversation = await chatApi.createConversation(undefined, ownerSignal)
        if (owner !== ownerRevision.current) {
          sending.current = false
          return
        }
        setChats(old => [conversation!, ...old.filter(chat => chat.id !== conversation!.id)])
        setActive(conversation)
        setMessagePage(1)
        setMessageTotal(0)
      }
    } catch (reason) {
      if (owner === ownerRevision.current && !ownerSignal?.aborted) {
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
      sending.current = false
      return
    }
    const conversationId = conversation.id
    const requestId = crypto.randomUUID()
    setPending(conversationId)
    setInput('')
    const now = new Date().toISOString()
    const currentMessages = conversation.messages ?? []
    const sequence = currentMessages.reduce((max, message) => Math.max(max, message.sequence), 0) + 1
    const optimistic: ChatMessage[] = [
      { id: crypto.randomUUID(), role: 'USER', content: text, status: 'COMPLETED', sequence, createdAt: now, updatedAt: now },
      { id: crypto.randomUUID(), role: 'ASSISTANT', content: '', status: 'PENDING', sequence: sequence + 1, createdAt: now, updatedAt: now },
    ]
    const optimisticConversation = (chat: Conversation) => ({
      ...chat, messages: mergeMessages(chat.messages ?? [], optimistic), updatedAt: now, lastMessageAt: now,
    })
    updateConversation(conversationId, optimisticConversation)
    try {
      const result = await chatApi.sendMessage(conversationId, text, requestId, ownerSignal)
      if (ownerSignal?.aborted || owner !== ownerRevision.current) return
      const updatedAt = new Date().toISOString()
      updateConversation(conversationId, chat => ({
        ...chat,
        messages: mergeMessages((chat.messages ?? []).filter(message =>
          !optimistic.some(item => item.id === message.id)), result.messages),
        updatedAt, lastMessageAt: updatedAt,
      }))
      setMessageTotal(total => total + (result.idempotent ? 0 : 2))
      void loadHistory(1)
    } catch (reason) {
      if (owner === ownerRevision.current && !ownerSignal?.aborted) {
        try {
          await refreshMessages(conversationId, owner)
        } catch {
          updateConversation(conversationId, chat => ({
            ...chat, messages: (chat.messages ?? []).filter(message =>
              !optimistic.some(item => item.id === message.id)),
          }))
        }
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
    } finally {
      sending.current = false
      if (owner === ownerRevision.current && !ownerSignal?.aborted) {
        setPending(current => current === conversationId ? null : current)
      }
    }
  }, [active, busy, input, limit, loadHistory, refreshMessages, status, updateConversation, userId, verifySession])

  const loadOlderMessages = useCallback(async () => {
    if (!activeId || !userId || messagePage <= 1 || messagesLoading) return
    const owner = ownerRevision.current
    const selection = selectionRevision.current
    const controller = new AbortController()
    const signal = scopedSignal(controller, ownerController.current)
    messageController.current?.abort()
    messageController.current = controller
    setMessagesLoading(true)
    try {
      const result = await chatApi.getMessages(activeId, {
        page: messagePage - 1, pageSize: MESSAGE_PAGE_SIZE,
      }, signal)
      if (signal.aborted || owner !== ownerRevision.current || selection !== selectionRevision.current) return
      updateConversation(activeId, chat => ({ ...chat, messages: mergeMessages(result.items, chat.messages ?? []) }))
      setMessagePage(result.page)
    } catch (reason) {
      if (!signal.aborted && owner === ownerRevision.current) setError(messageError(reason))
    } finally {
      if (owner === ownerRevision.current && selection === selectionRevision.current) setMessagesLoading(false)
    }
  }, [activeId, messagePage, messagesLoading, updateConversation, userId])

  const loadMoreHistory = useCallback(() => {
    if (!historyLoading && historyPage * HISTORY_PAGE_SIZE < historyTotal) {
      void loadHistory(historyPage + 1, true)
    }
  }, [historyLoading, historyPage, historyTotal, loadHistory])

  const remove = useCallback(async (id: string) => {
    const owner = ownerRevision.current
    const signal = ownerController.current?.signal
    try {
      await chatApi.deleteConversation(id, signal)
      if (signal?.aborted || owner !== ownerRevision.current) return
      setChats(old => old.filter(chat => chat.id !== id))
      setHistoryTotal(total => Math.max(0, total - 1))
      if (activeId === id) select(null)
    } catch (reason) {
      if (owner === ownerRevision.current && !signal?.aborted) {
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
    }
  }, [activeId, select, verifySession])

  const rename = useCallback(async (id: string, title: string) => {
    if (!title.trim()) return
    const owner = ownerRevision.current
    const signal = ownerController.current?.signal
    try {
      const conversation = await chatApi.renameConversation(id, title, signal)
      if (signal?.aborted || owner !== ownerRevision.current) return
      updateConversation(id, chat => ({ ...chat, ...conversation }))
      setQuery('')
    } catch (reason) {
      if (owner === ownerRevision.current && !signal?.aborted) {
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
    }
  }, [updateConversation, verifySession])

  const setConsent = useCallback(async (accepted: boolean) => {
    const owner = ownerRevision.current
    const signal = ownerController.current?.signal
    setConsentChoice(accepted)
    setConsentBusy(true)
    setError('')
    try {
      let consentAt: string | null = null
      if (accepted) consentAt = (await chatApi.grantConsent(signal)).consentAt
      else await chatApi.revokeConsent(signal)
      if (owner === ownerRevision.current && !signal?.aborted) {
        setStatus(old => old ? { ...old, consented: accepted, consentAt } : old)
      }
      const next = await chatApi.getStatus(signal)
      if (owner === ownerRevision.current && !signal?.aborted) setStatus(next)
    } catch (reason) {
      if (owner === ownerRevision.current && !signal?.aborted) {
        setConsentChoice(null)
        setError(messageError(reason))
        if (reason instanceof SessionExpired) void verifySession()
      }
    } finally {
      if (owner === ownerRevision.current) {
        setConsentBusy(false)
        if (!signal?.aborted) setConsentChoice(null)
      }
    }
  }, [verifySession])

  return {
    active, input, setInput, query, setQuery, pending, busy, canSend, limit, error, setError,
    status, consented, consentBusy, statusLoading: status === null, history: chats, historyLoading,
    historyHasMore: historyPage * HISTORY_PAGE_SIZE < historyTotal,
    messagesLoading, hasOlderMessages: messagePage > 1, hasChats: historyTotal > 0,
    select, send, remove, rename, loadMoreHistory, loadOlderMessages,
    acceptConsent: () => setConsent(true), revokeConsent: () => setConsent(false),
  }
}

export type ChatState = ReturnType<typeof useAIChat>
