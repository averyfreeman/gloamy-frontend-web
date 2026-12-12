<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import {
  useCoworkStore,
  type ConversationThread,
  type HistorySessionSummary,
} from '@/stores/cowork'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const coworkStore = useCoworkStore()

const searchQuery = ref('')
const selectedThreadId = ref<string | null>(null)
const activeThread = ref<ConversationThread | null>(null)
const isLoadingThread = ref(false)
const threadError = ref<string | null>(null)
const expandedPreviews = ref<Record<string, boolean>>({})
const transcriptRef = ref<HTMLElement | null>(null)
const selectedText = ref('')
const copiedKey = ref<string | null>(null)

const filteredSessions = computed<HistorySessionSummary[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return coworkStore.sessions
  return coworkStore.sessions.filter(session =>
    session.label.toLowerCase().includes(q)
    || session.preview.toLowerCase().includes(q),
  )
})

const selectedSession = computed<HistorySessionSummary | null>(() => {
  if (!selectedThreadId.value) return null
  return coworkStore.sessions.find(session => session.id === selectedThreadId.value) ?? null
})

const hasSelection = computed(() => selectedText.value.length > 0)

function isPreviewExpandable(preview: string): boolean {
  return preview.includes('\n') || preview.length > 110
}

function togglePreview(sessionId: string) {
  expandedPreviews.value[sessionId] = !expandedPreviews.value[sessionId]
}

function formatTimestamp(raw: string): string {
  if (!raw) return ''
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  const sameYear = date.getFullYear() === now.getFullYear()
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  })
}

async function openThread(threadId: string) {
  selectedThreadId.value = threadId
  selectedText.value = ''
  threadError.value = null
  isLoadingThread.value = true
  try {
    const thread = await coworkStore.loadSessionHistory(threadId)
    if (selectedThreadId.value !== threadId) return
    if (!thread) {
      activeThread.value = null
      threadError.value = 'Unable to load this conversation transcript.'
      return
    }
    activeThread.value = thread
  } finally {
    if (selectedThreadId.value === threadId) {
      isLoadingThread.value = false
    }
  }
}

async function refreshHistory() {
  await coworkStore.fetchHistory()
  const queryThread = typeof route.query.thread === 'string' ? route.query.thread : null
  const preferredId = queryThread ?? selectedThreadId.value
  if (preferredId && coworkStore.sessions.some(session => session.id === preferredId)) {
    await openThread(preferredId)
  } else if (coworkStore.sessions.length > 0) {
    await openThread(coworkStore.sessions[0]!.id)
  } else {
    selectedThreadId.value = null
    activeThread.value = null
  }
}

function captureTranscriptSelection() {
  const container = transcriptRef.value
  const selection = window.getSelection()
  if (!container || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
    selectedText.value = ''
    return
  }

  const anchor = selection.anchorNode
  const focus = selection.focusNode
  const inTranscript = (anchor !== null && container.contains(anchor))
    || (focus !== null && container.contains(focus))
  if (!inTranscript) {
    selectedText.value = ''
    return
  }

  selectedText.value = selection.toString().trim()
}

async function sendSelectedTextToChat() {
  captureTranscriptSelection()
  const snippet = selectedText.value.trim()
  if (!snippet) return

  const existing = coworkStore.draftMessage.trim()
  coworkStore.setDraftMessage(existing ? `${existing}\n\n${snippet}` : snippet)
  window.getSelection()?.removeAllRanges()
  selectedText.value = ''
  await router.push({ path: '/cowork' })
}

async function copyText(text: string, key: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copiedKey.value = key
    setTimeout(() => {
      if (copiedKey.value === key) copiedKey.value = null
    }, 1500)
  } catch {
  }
}

async function copyFullTranscript() {
  if (!activeThread.value?.messages.length) return
  const formatted = activeThread.value.messages
    .map(msg => `${msg.role === 'user' ? 'You' : 'Owly'}:\n${msg.content}`)
    .join('\n\n---\n\n')
  await copyText(formatted, 'full-transcript')
}

watch(() => auth.token, (token) => {
  if (token) {
    void refreshHistory()
  }
})

onMounted(() => {
  document.addEventListener('selectionchange', captureTranscriptSelection)
  void refreshHistory()
})

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', captureTranscriptSelection)
})
</script>

<template>
  <div class="h-full w-full flex flex-col bg-background overflow-hidden">
    <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] divide-y lg:divide-y-0 lg:divide-x divide-border/60">
      <!-- Left Pane: Searchable Conversation List -->
      <section class="flex flex-col min-h-0 bg-card/30" aria-label="Conversation history list">
        <div class="p-4 border-b border-border/60 flex flex-col gap-3 shrink-0">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h1 class="text-[15px] font-semibold text-foreground">History</h1>
              <p class="text-[12px] text-muted-foreground">
                {{ coworkStore.sessions.length }} {{ coworkStore.sessions.length === 1 ? 'conversation' : 'conversations' }}
              </p>
            </div>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-background/70 px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
              :disabled="coworkStore.isLoading"
              @click="refreshHistory"
            >
              <Icon
                :icon="coworkStore.isLoading ? 'hugeicons:loading-03' : 'hugeicons:refresh'"
                class="size-3.5"
                :class="coworkStore.isLoading ? 'animate-spin' : ''"
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>

          <div class="relative">
            <Icon
              icon="hugeicons:search-01"
              class="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              v-model="searchQuery"
              type="search"
              placeholder="Search titles or previews..."
              aria-label="Search conversations"
              class="w-full rounded-lg border border-border/70 bg-background/80 pl-9 pr-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-ring"
            >
          </div>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1.5">
          <div
            v-if="coworkStore.historyError && coworkStore.sessions.length === 0"
            class="p-4 rounded-lg border border-destructive/30 bg-destructive/5 text-[13px] text-muted-foreground flex flex-col gap-2"
          >
            <p class="text-foreground font-medium">Couldn't load conversation history</p>
            <p class="text-[12px]">{{ coworkStore.historyError }}</p>
            <button
              type="button"
              class="self-start rounded-md border border-border px-3 py-1.5 text-[12px] font-medium text-foreground hover:bg-muted/40"
              @click="refreshHistory"
            >
              Retry
            </button>
          </div>

          <div
            v-else-if="!coworkStore.isLoading && coworkStore.sessions.length === 0"
            class="p-6 text-center flex flex-col items-center gap-3 text-muted-foreground"
          >
            <Icon icon="hugeicons:clock-01" class="size-8 opacity-50" aria-hidden="true" />
            <div class="space-y-1">
              <p class="text-[13px] font-medium text-foreground">No saved conversations yet</p>
              <p class="text-[12px]">Start a chat and it will appear here for search and review.</p>
            </div>
            <RouterLink
              to="/cowork"
              class="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground hover:opacity-90 transition-opacity"
            >
              <Icon icon="hugeicons:chat-01" class="size-3.5" aria-hidden="true" />
              <span>Start a Chat</span>
            </RouterLink>
          </div>

          <div
            v-else-if="filteredSessions.length === 0"
            class="p-6 text-center text-[13px] text-muted-foreground"
          >
            No conversations match “{{ searchQuery }}”.
          </div>

          <div
            v-for="session in filteredSessions"
            :key="session.id"
            class="rounded-xl border transition-colors"
            :class="selectedThreadId === session.id
              ? 'border-border bg-muted/45 shadow-xs'
              : 'border-transparent hover:border-border/50 hover:bg-muted/25'"
          >
            <button
              type="button"
              class="w-full text-left px-3.5 pt-3 pb-2.5 flex flex-col gap-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-xl"
              @click="openThread(session.id)"
            >
              <div class="flex items-start justify-between gap-2">
                <span class="text-[13.5px] font-semibold text-foreground leading-snug line-clamp-2">
                  {{ session.label }}
                </span>
              </div>

              <div class="flex items-center gap-2 text-[11.5px] text-muted-foreground">
                <span>{{ formatTimestamp(session.updatedAt) }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ session.messageCount }} {{ session.messageCount === 1 ? 'message' : 'messages' }}</span>
              </div>

              <p
                v-if="session.preview"
                class="text-[12.5px] leading-relaxed text-muted-foreground/90 whitespace-pre-line break-words"
                :class="expandedPreviews[session.id] ? '' : 'line-clamp-2'"
              >
                {{ session.preview }}
              </p>
            </button>

            <div
              v-if="session.preview && isPreviewExpandable(session.preview)"
              class="px-3.5 pb-2.5 -mt-1 flex justify-end"
            >
              <button
                type="button"
                class="text-[11.5px] font-medium text-sky-400 hover:text-sky-300 transition-colors"
                @click.stop="togglePreview(session.id)"
              >
                {{ expandedPreviews[session.id] ? 'Show less' : 'Show more' }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Right Pane: Read-Only Transcript Viewer (Zero Chat Box) -->
      <section class="flex flex-col min-h-0 bg-background" aria-label="Conversation transcript">
        <header class="px-6 py-4 border-b border-border/60 flex flex-col gap-3 shrink-0 bg-card/20">
          <div class="min-w-0">
            <h2 class="text-[16px] font-semibold text-foreground leading-snug line-clamp-2">
              {{ selectedSession?.label ?? 'Select a conversation' }}
            </h2>
            <div class="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
              <span v-if="selectedSession">{{ formatTimestamp(selectedSession.updatedAt) }}</span>
              <span v-if="selectedSession" aria-hidden="true">·</span>
              <span v-if="activeThread">{{ activeThread.messages.length }} {{ activeThread.messages.length === 1 ? 'message' : 'messages' }}</span>
              <span
                v-if="activeThread?.skill_profile"
                class="inline-flex items-center rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] text-foreground/90"
              >
                {{ activeThread.skill_profile.name ?? activeThread.skill_profile.id }}
              </span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="send-selection-to-chat"
              class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors"
              :class="hasSelection
                ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                : 'border border-border/70 bg-muted/30 text-muted-foreground cursor-not-allowed'"
              :disabled="!hasSelection"
              :title="hasSelection
                ? 'Send highlighted text into the Chat composer'
                : 'Highlight text in the transcript below to enable Send selected text to Chat'"
              @mousedown.prevent
              @click="sendSelectedTextToChat"
            >
              <Icon icon="hugeicons:chat-01" class="size-3.5" aria-hidden="true" />
              <span>
                Send selected text to Chat{{ hasSelection ? ` (${selectedText.length} chars)` : '' }}
              </span>
            </button>

            <button
              v-if="activeThread?.messages.length"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/70 px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
              @click="copyFullTranscript"
            >
              <Icon :icon="copiedKey === 'full-transcript' ? 'hugeicons:tick-02' : 'hugeicons:copy-01'" class="size-3.5" aria-hidden="true" />
              <span>{{ copiedKey === 'full-transcript' ? 'Copied' : 'Copy all' }}</span>
            </button>

            <RouterLink
              v-if="selectedThreadId"
              :to="{ path: '/cowork', query: { thread: selectedThreadId } }"
              class="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/70 px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
            >
              <Icon icon="hugeicons:arrow-up-right-01" class="size-3.5" aria-hidden="true" />
              <span>Resume in Chat</span>
            </RouterLink>

            <span class="ml-auto text-[11.5px] text-muted-foreground/75">
              Read-only transcript — highlight text to send to Chat
            </span>
          </div>
        </header>

        <div
          ref="transcriptRef"
          class="flex-1 min-h-0 overflow-y-auto px-6 py-6 select-text"
          @mouseup="captureTranscriptSelection"
          @keyup="captureTranscriptSelection"
        >
          <div v-if="isLoadingThread" class="max-w-[780px] mx-auto py-12 flex items-center justify-center gap-2 text-[13px] text-muted-foreground">
            <Icon icon="hugeicons:loading-03" class="size-4 animate-spin" aria-hidden="true" />
            <span>Loading transcript…</span>
          </div>

          <div v-else-if="threadError" class="max-w-[780px] mx-auto py-12 text-center text-[13px] text-destructive">
            {{ threadError }}
          </div>

          <div
            v-else-if="!activeThread"
            class="max-w-[780px] mx-auto py-16 text-center flex flex-col items-center gap-2 text-muted-foreground"
          >
            <Icon icon="hugeicons:message-01" class="size-8 opacity-40" aria-hidden="true" />
            <p class="text-[14px] font-medium text-foreground">No conversation selected</p>
            <p class="text-[12.5px]">Choose a conversation on the left to inspect its full read-only transcript.</p>
          </div>

          <div
            v-else-if="activeThread.messages.length === 0"
            class="max-w-[780px] mx-auto py-16 text-center text-[13px] text-muted-foreground"
          >
            This conversation has no persisted messages yet.
          </div>

          <div v-else class="max-w-[780px] mx-auto flex flex-col gap-5">
            <article
              v-for="(msg, index) in activeThread.messages"
              :key="`${activeThread.thread_id}-${index}`"
              class="rounded-2xl border p-4 transition-colors select-text"
              :class="msg.role === 'user'
                ? 'border-border/70 bg-muted/35'
                : 'border-border/50 bg-card/50'"
            >
              <div class="flex items-center justify-between gap-2 mb-2">
                <span
                  class="text-[11.5px] font-semibold uppercase tracking-wider"
                  :class="msg.role === 'user' ? 'text-sky-400' : 'text-emerald-400'"
                >
                  {{ msg.role === 'user' ? 'You' : 'Owly' }}
                </span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11.5px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors select-none"
                  :title="`Copy ${msg.role === 'user' ? 'user' : 'assistant'} message`"
                  @click="copyText(msg.content, `msg-${index}`)"
                >
                  <Icon :icon="copiedKey === `msg-${index}` ? 'hugeicons:tick-02' : 'hugeicons:copy-01'" class="size-3.5" aria-hidden="true" />
                  <span>{{ copiedKey === `msg-${index}` ? 'Copied' : 'Copy' }}</span>
                </button>
              </div>
              <div class="text-[14px] leading-[1.65] text-foreground whitespace-pre-wrap break-words select-text">
                {{ msg.content }}
              </div>
            </article>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
