import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from './auth'

interface HistoryEntry {
  id: string
  title: string
  updated_at: string
  created_at: string
  message_count: number
}

interface SessionMessage {
  role: string
  content: string
}

interface ConversationThread {
  thread_id: string
  messages: SessionMessage[]
  skill_profile?: { id: string; name?: string; catalog_revision: string }
}

export const useCoworkStore = defineStore('cowork', () => {
  const route = useRoute()
  const currentSessionId = computed(() => typeof route.query.thread === 'string' ? route.query.thread : null)
  const sessions = ref<{ id: string; label: string; icon: string }[]>([])
  const isLoading = ref(false)

  const auth = useAuthStore()

  async function fetchHistory() {
    if (isLoading.value) return
    isLoading.value = true
    try {
      const response = await auth.fetchWithAuth<{ history: HistoryEntry[] }>('/api/history')
      sessions.value = response.history.map(entry => ({
        id: entry.id,
        label: entry.title,
        icon: 'hugeicons:message-01',
      }))
    } catch (error) {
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
    isLoading,
    fetchHistory,
    loadSessionHistory,
  }
})

