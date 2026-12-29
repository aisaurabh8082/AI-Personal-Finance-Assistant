export type ChatMessageRole = 'USER' | 'ASSISTANT'
export type ChatMessageStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'

export interface ChatMessage {
  id: string
  role: ChatMessageRole
  content: string
  status: ChatMessageStatus
  sequence: number
  createdAt: string
  updatedAt: string
  visualizations?: unknown[]
}

export interface Conversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  lastMessageAt: string | null
  messages?: ChatMessage[]
}

export interface ChatPage<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface ChatStatus {
  enabled: boolean
  configured: boolean
  available: boolean
  reason: string | null
  consented: boolean
  consentAt: string | null
  historyAvailable: boolean
  connectivityVerified: false
  messageLimit: number
  outputTokenLimit: number
  remainingGenerations: number
}

export interface ChatSubmission {
  requestId: string
  idempotent: boolean
  messages: [ChatMessage, ChatMessage]
  usage: {
    inputTokens: number | null
    cachedInputTokens: number | null
    outputTokens: number | null
    totalTokens: number | null
  }
  estimatedCostUsd: string | null
  durationMs: number | null
}
