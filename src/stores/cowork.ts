import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { ReasoningEffortLevel } from '@/lib/reasoning'
import { useAuthStore } from './auth'

export interface HistoryEntry {
  id: string
  title: string
  preview?: string
  updated_at: string
  created_at: string
  message_count: number
}

export interface HistorySessionSummary {
  id: string
  label: string
  preview: string
  updatedAt: string
  createdAt: string
  messageCount: number
  icon: string
}

export interface SessionMessage {
  role: string
  content: string
}

export interface ConversationThread {
  thread_id: string
  messages: SessionMessage[]
  skill_profile?: { id: string; name?: string; catalog_revision: string }
}

export const useCoworkStore = defineStore('cowork', () => {
  const route = useRoute()
  const currentSessionId = computed(() => typeof route.query.thread === 'string' ? route.query.thread : null)
  const sessions = ref<HistorySessionSummary[]>([])
  const draftMessage = ref('')
  const reasoningEffort = ref<ReasoningEffortLevel | ''>('')
  const isLoading = ref(false)
  const hasLoaded = ref(false)
  const historyError = ref<string | null>(null)

  const auth = useAuthStore()

  function setDraftMessage(text: string) {
    draftMessage.value = text
  }

  function clearDraftMessage() {
    draftMessage.value = ''
  }

  function setReasoningEffort(next: ReasoningEffortLevel | '') {
    reasoningEffort.value = next
  }

  async function fetchHistory() {
    if (isLoading.value) return
    isLoading.value = true
    historyError.value = null
    try {
      const response = await auth.fetchWithAuth<{ history: HistoryEntry[] }>('/api/history')
      sessions.value = (Array.isArray(response.history) ? response.history : []).map(entry => ({
        id: entry.id,
        label: entry.title,
        preview: typeof entry.preview === 'string' ? entry.preview : '',
        updatedAt: entry.updated_at,
        createdAt: entry.created_at,
        messageCount: typeof entry.message_count === 'number' ? entry.message_count : 0,
        icon: 'hugeicons:message-01',
      }))
      hasLoaded.value = true
    } catch (error) {
      historyError.value = error instanceof Error ? error.message : 'Unable to load history.'
      console.error('Failed to fetch chat history:', error)
    } finally {
      isLoading.value = false
    }
  }

  async function loadSessionHistory(threadId: string): Promise<ConversationThread | null> {
    try {
      return await auth.fetchWithAuth<ConversationThread>(`/api/session/${encodeURIComponent(threadId)}`)
    } catch (error) {
      console.error('Failed to load session history:', error)
      return null
    }
  }

  return {
    currentSessionId,
    sessions,
    draftMessage,
    reasoningEffort,
    isLoading,
    hasLoaded,
    historyError,
    setDraftMessage,
    clearDraftMessage,
    setReasoningEffort,
    fetchHistory,
    loadSessionHistory,
  }
})
