<script setup lang="ts">
import type { SSEEvent } from '@/lib/sse'
import { Icon } from '@iconify/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, unref } from 'vue'
import { SSEClient } from '@/lib/sse'
import { useAuthStore } from '@/stores/auth'

type LogLevel = 'debug' | 'info' | 'warn' | 'error'
type LogOrigin = 'daemon' | 'runtime_trace' | 'live'
type OriginFilter = 'all' | LogOrigin

interface LogEntry {
  id: string
  timestamp: Date
  level: LogLevel
  source: string
  origin: LogOrigin
  message: string
  type: string
  details?: unknown
}

type RawLog = Record<string, unknown>

const auth = useAuthStore()
const logs = ref<LogEntry[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const searchQuery = ref('')
const activeLevel = ref<'All' | LogLevel>('All')
const activeOrigin = ref<OriginFilter>('all')
const expandedId = ref<string | null>(null)
const copiedState = ref<'idle' | 'all' | 'entry'>('idle')
const paused = ref(false)
const connected = ref(false)
const autoScroll = ref(true)
const containerRef = ref<HTMLElement | null>(null)

const maxEntries = 500
let logCounter = 0
let sseClient: SSEClient | null = null
let copiedResetTimer: ReturnType<typeof setTimeout> | null = null

const levels: Array<'All' | LogLevel> = ['All', 'debug', 'info', 'warn', 'error']
const origins: Array<{ id: OriginFilter, label: string }> = [
  { id: 'all', label: 'All Sources' },
  { id: 'daemon', label: 'Daemon' },
  { id: 'runtime_trace', label: 'Runtime Trace' },
  { id: 'live', label: 'Live Stream' },
]

const filteredLogs = computed(() => {
  let result = logs.value

  if (activeOrigin.value !== 'all') {
    result = result.filter(log => log.origin === activeOrigin.value)
  }

  if (activeLevel.value !== 'All') {
    result = result.filter(log => log.level === activeLevel.value)
  }

  const query = searchQuery.value.trim().toLowerCase()
  if (query) {
    result = result.filter((log) => {
      const detailsText = log.details !== undefined ? stringifyValue(log.details).toLowerCase() : ''
      return log.message.toLowerCase().includes(query)
        || log.source.toLowerCase().includes(query)
        || log.type.toLowerCase().includes(query)
        || log.origin.toLowerCase().includes(query)
        || detailsText.includes(query)
    })
  }

  return result
})

const levelCounts = computed(() => {
  const counts: Record<LogLevel, number> = { debug: 0, info: 0, warn: 0, error: 0 }
  const sourcePool = activeOrigin.value === 'all'
    ? logs.value
    : logs.value.filter(log => log.origin === activeOrigin.value)
  for (const log of sourcePool) {
    counts[log.level]++
  }
  return counts
})

const originCounts = computed(() => {
  const counts: Record<OriginFilter, number> = {
    all: logs.value.length,
    daemon: 0,
    runtime_trace: 0,
    live: 0,
  }
  for (const log of logs.value) {
    counts[log.origin]++
  }
  return counts
})

function asText(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return null
}

function stringifyValue(value: unknown): string {
  const text = asText(value)
  if (text !== null) {
    return text
  }

  try {
    return JSON.stringify(value)
  }
  catch {
    return '[unserializable]'
  }
}

function formatPrettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  }
  catch {
    return stringifyValue(value)
  }
}

function normalizeLevel(value: unknown): LogLevel {
  const normalized = asText(value)?.toLowerCase()
  if (normalized === 'debug' || normalized === 'trace') {
    return 'debug'
  }
  if (normalized === 'warn' || normalized === 'warning') {
    return 'warn'
  }
  if (normalized === 'error' || normalized === 'failed') {
    return 'error'
  }
  return 'info'
}

function normalizeOrigin(raw: RawLog): LogOrigin {
  const explicit = asText(raw.origin)?.toLowerCase()
  if (explicit === 'runtime_trace' || explicit === 'trace') {
    return 'runtime_trace'
  }
  if (explicit === 'live' || explicit === 'sse') {
    return 'live'
  }
  if (explicit === 'daemon') {
    return 'daemon'
  }
  const source = asText(raw.source)?.toLowerCase() ?? ''
  if (source === 'runtime_trace') {
    return 'runtime_trace'
  }
  return 'daemon'
}

function levelFromEvent(event: SSEEvent): LogLevel {
  const type = String(event.type ?? '').toLowerCase()
  if (type.includes('error')) {
    return 'error'
  }
  if (type.includes('warn')) {
    return 'warn'
  }
  if (type.includes('debug')) {
    return 'debug'
  }
  if (event.success === false) {
    return 'error'
  }
  return 'info'
}

function sourceFromEvent(event: SSEEvent): string {
  return asText(event.component)
    ?? asText(event.provider)
    ?? asText(event.tool)
    ?? asText(event.type)
    ?? 'runtime'
}

function messageFromEvent(event: SSEEvent): string {
  const primary = asText(event.message) ?? asText(event.content) ?? asText(event.data)
  if (primary !== null) {
    return primary
  }

  const details = Object.entries(event)
    .filter(([key]) => !['type', 'timestamp', 'message', 'content', 'data'].includes(key))
    .slice(0, 4)
    .map(([key, value]) => `${key}=${stringifyValue(value)}`)

  if (details.length === 0) {
    return String(event.type ?? 'event')
  }

  return details.join(' | ')
}

function detailsFromEvent(event: SSEEvent): Record<string, unknown> | undefined {
  const entries = Object.entries(event)
    .filter(([key]) => !['type', 'timestamp', 'message'].includes(key))
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function appendLog(entry: LogEntry) {
  logs.value = [...logs.value, entry].slice(-maxEntries)

  if (autoScroll.value) {
    void nextTick(() => {
      const container = containerRef.value
      if (container) {
        container.scrollTop = container.scrollHeight
      }
    })
  }
}

function appendSseEvent(event: SSEEvent) {
  if (paused.value) {
    return
  }

  const timestampRaw = asText(event.timestamp)
  const timestamp = timestampRaw ? new Date(timestampRaw) : new Date()

  logCounter += 1
  appendLog({
    id: `sse-${logCounter}`,
    timestamp: Number.isNaN(timestamp.getTime()) ? new Date() : timestamp,
    level: levelFromEvent(event),
    source: sourceFromEvent(event),
    origin: 'live',
    message: messageFromEvent(event),
    type: String(event.type ?? 'event'),
    details: detailsFromEvent(event),
  })
}

function mapRawLog(log: RawLog, index: number): LogEntry {
  const timestampRaw = asText(log.timestamp)
  const timestamp = timestampRaw ? new Date(timestampRaw) : new Date()

  return {
    id: asText(log.id) ?? `log-${index}`,
    timestamp: Number.isNaN(timestamp.getTime()) ? new Date() : timestamp,
    level: normalizeLevel(log.level),
    source: asText(log.source) ?? asText(log.module) ?? 'system',
    origin: normalizeOrigin(log),
    message: asText(log.message) ?? asText(log.msg) ?? stringifyValue(log),
    type: asText(log.type) ?? 'log',
    details: log.details !== undefined && log.details !== null ? log.details : undefined,
  }
}

function normalizeLogsResponse(response: unknown): RawLog[] {
  if (Array.isArray(response)) {
    return response.filter(item => !!item && typeof item === 'object') as RawLog[]
  }

  if (response && typeof response === 'object' && 'logs' in response) {
    const logsField = (response as { logs?: unknown }).logs
    if (Array.isArray(logsField)) {
      return logsField.filter(item => !!item && typeof item === 'object') as RawLog[]
    }
  }

  return []
}

async function fetchSnapshot(showLoading = true) {
  if (showLoading) {
    loading.value = true
  }

  error.value = null

  try {
    const response = await auth.fetchWithAuth(`/api/logs?limit=${maxEntries}`)
    const rawLogs = normalizeLogsResponse(response)
    logs.value = rawLogs.map(mapRawLog).slice(-maxEntries)
  }
  catch (err: unknown) {
    error.value = err instanceof Error ? err.message : 'Failed to load logs'
    logs.value = []
  }
  finally {
    if (showLoading) {
      loading.value = false
    }
  }
}

function connectSse() {
  sseClient?.disconnect()

  sseClient = new SSEClient({
    path: '/api/events',
    verifyGateway: auth.verifyStreamGateway,
    getBaseUrl: () => String(unref(auth.baseUrl) ?? '').trim(),
    getToken: () => {
      const token = unref(auth.token)
      return typeof token === 'string' && token.trim().length > 0 ? token : null
    },
  })

  sseClient.onConnect = () => {
    connected.value = true
  }

  sseClient.onError = (err) => {
    connected.value = false
    if (err instanceof Error && err.message.includes('401')) {
      sseClient?.disconnect()
    }
  }

  sseClient.onEvent = (event) => {
    appendSseEvent(event)
  }

  sseClient.connect()
}

function clearLogs() {
  logs.value = []
  expandedId.value = null
}

function togglePause() {
  paused.value = !paused.value
}

function toggleExpand(id: string) {
  expandedId.value = expandedId.value === id ? null : id
}

function formatEntryLine(log: LogEntry): string {
  const base = `${log.timestamp.toISOString()} [${log.level.toUpperCase()}] [${log.origin}/${log.source}] (${log.type}) ${log.message}`
  if (log.details !== undefined) {
    return `${base} ${stringifyValue(log.details)}`
  }
  return base
}

function markCopied(kind: 'all' | 'entry') {
  copiedState.value = kind
  if (copiedResetTimer) {
    clearTimeout(copiedResetTimer)
  }
  copiedResetTimer = setTimeout(() => {
    copiedState.value = 'idle'
    copiedResetTimer = null
  }, 1800)
}

async function copyFilteredLogs() {
  if (filteredLogs.value.length === 0) {
    return
  }
  const text = filteredLogs.value.map(formatEntryLine).join('\n')
  try {
    await navigator.clipboard.writeText(text)
    markCopied('all')
  }
  catch {
    error.value = 'Clipboard copy was blocked by the browser.'
  }
}

async function copySingleEntry(log: LogEntry) {
  try {
    await navigator.clipboard.writeText(formatEntryLine(log))
    markCopied('entry')
  }
  catch {
    error.value = 'Clipboard copy was blocked by the browser.'
  }
}

function exportFilteredJsonl() {
  if (filteredLogs.value.length === 0) {
    return
  }
  const lines = filteredLogs.value.map(log => JSON.stringify({
    id: log.id,
    timestamp: log.timestamp.toISOString(),
    level: log.level,
    origin: log.origin,
    source: log.source,
    type: log.type,
    message: log.message,
    ...(log.details !== undefined ? { details: log.details } : {}),
  }))
  const blob = new Blob([`${lines.join('\n')}\n`], { type: 'application/x-ndjson' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const stamp = new Date().toISOString().slice(0, 10)
  link.href = url
  link.download = `owly-logs-${stamp}.jsonl`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function formatTimestamp(date: Date): string {
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  const seconds = date.getSeconds().toString().padStart(2, '0')
  const ms = date.getMilliseconds().toString().padStart(3, '0')
  return `${hours}:${minutes}:${seconds}.${ms}`
}

function formatDate(date: Date): string {
  const day = date.getDate()
  const month = date.toLocaleString('en-US', { month: 'short' })
  return `${month} ${day}`
}

function formatLevelLabel(level: string): string {
  if (level === 'All') {
    return 'All'
  }
  return level.toUpperCase()
}

function originLabel(origin: LogOrigin): string {
  if (origin === 'runtime_trace') {
    return 'Trace'
  }
  if (origin === 'live') {
    return 'Live'
  }
  return 'Daemon'
}

function originBadgeClass(origin: LogOrigin): string {
  if (origin === 'runtime_trace') {
    return 'bg-sky-500/15 text-sky-300 border-sky-400/30'
  }
  if (origin === 'live') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
  }
  return 'bg-muted/60 text-muted-foreground border-border/50'
}

function levelIcon(level: LogLevel): string {
  if (level === 'debug') {
    return 'hugeicons:bug-01'
  }
  if (level === 'info') {
    return 'hugeicons:information-circle'
  }
  if (level === 'warn') {
    return 'hugeicons:alert-01'
  }
  return 'hugeicons:cancel-circle'
}

function levelColor(level: LogLevel): string {
  if (level === 'debug') {
    return 'text-slate-400'
  }
  if (level === 'info') {
    return 'text-sky-400'
  }
  if (level === 'warn') {
    return 'text-amber-400'
  }
  return 'text-red-400'
}

function handleScroll() {
  const container = containerRef.value
  if (!container) {
    return
  }

  const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight
  autoScroll.value = distanceFromBottom < 50
}

onMounted(async () => {
  await fetchSnapshot()
  connectSse()
})

onUnmounted(() => {
  if (copiedResetTimer) {
    clearTimeout(copiedResetTimer)
    copiedResetTimer = null
  }
  sseClient?.disconnect()
  sseClient = null
})
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-background text-[15px]">
    <div class="flex-shrink-0 px-6 pt-5 pb-4 border-b border-border/40 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="relative flex-1 min-w-[220px] max-w-md">
          <Icon icon="hugeicons:search-01" class="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Search daemon logs, trace events, payloads..."
            class="w-full pl-10 pr-4 py-2 text-[13px] rounded-xl bg-card/50 border border-border/50 focus:outline-none focus:border-sky-400/60 text-foreground placeholder:text-muted-foreground"
          >
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border border-border/40 text-muted-foreground"
            :title="connected ? 'Receiving live SSE stream events' : 'Showing local daemon & runtime trace log files'"
          >
            <span class="size-2 rounded-full" :class="connected ? 'bg-emerald-500' : 'bg-slate-500'" />
            {{ connected ? 'Live Stream' : 'Local Files' }}
          </span>

          <button
            type="button"
            class="px-3 py-1.5 text-[12px] font-medium rounded-xl border border-border/60 hover:bg-card/60 transition-colors disabled:opacity-40"
            :disabled="filteredLogs.length === 0"
            data-testid="copy-logs-btn"
            @click="copyFilteredLogs"
          >
            {{ copiedState === 'all' ? 'Copied' : 'Copy logs' }}
          </button>

          <button
            type="button"
            class="px-3 py-1.5 text-[12px] font-medium rounded-xl border border-border/60 hover:bg-card/60 transition-colors disabled:opacity-40"
            :disabled="filteredLogs.length === 0"
            data-testid="export-logs-btn"
            @click="exportFilteredJsonl"
          >
            Export JSONL
          </button>

          <button
            type="button"
            class="px-3 py-1.5 text-[12px] font-medium rounded-xl transition-colors"
            :class="paused ? 'text-foreground border border-border/60' : 'text-primary border border-primary/30'"
            @click="togglePause"
          >
            {{ paused ? 'Resume' : 'Pause' }}
          </button>

          <button
            type="button"
            class="px-3 py-1.5 text-[12px] font-medium rounded-xl border border-border/60 hover:bg-card/60 transition-colors"
            @click="fetchSnapshot()"
          >
            Refresh
          </button>

          <button
            type="button"
            class="px-3 py-1.5 text-[12px] font-medium rounded-xl border border-border/60 hover:bg-card/60 transition-colors"
            @click="clearLogs"
          >
            Clear
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by log level">
          <button
            v-for="level in levels"
            :key="level"
            type="button"
            class="px-3 py-1 text-[12px] font-medium rounded-lg whitespace-nowrap transition-colors flex items-center gap-1.5 border"
            :class="activeLevel === level
              ? 'bg-sky-500/15 text-sky-300 border-sky-400/40'
              : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-card/50'"
            :data-testid="`level-filter-${level.toLowerCase()}`"
            @click="activeLevel = level"
          >
            <Icon v-if="level !== 'All'" :icon="levelIcon(level)" class="size-3.5" :class="levelColor(level)" />
            {{ formatLevelLabel(level) }}
            <span v-if="level !== 'All'" class="text-[10px] opacity-75">({{ levelCounts[level] }})</span>
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by log source">
          <button
            v-for="origin in origins"
            :key="origin.id"
            type="button"
            class="px-2.5 py-1 text-[12px] font-medium rounded-lg whitespace-nowrap transition-colors flex items-center gap-1.5 border"
            :class="activeOrigin === origin.id
              ? 'bg-card text-foreground border-border/80'
              : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-card/50'"
            :data-testid="`source-filter-${origin.id}`"
            @click="activeOrigin = origin.id"
          >
            {{ origin.label }}
            <span class="text-[10px] opacity-75">({{ originCounts[origin.id] }})</span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="loading" class="flex-1 overflow-y-auto px-6 py-4">
      <div
        v-for="i in 8"
        :key="i"
        class="h-10 rounded-xl bg-card/30 border border-border/30 animate-pulse mb-2"
      />
    </div>

    <div
      v-else
      ref="containerRef"
      class="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6 sm:py-4"
      @scroll="handleScroll"
    >
      <div v-if="error" class="mb-4 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[12px] text-amber-400 flex items-center gap-2">
        <Icon icon="hugeicons:alert-01" class="size-4 shrink-0" />
        <span>{{ error }}</span>
      </div>

      <div v-if="filteredLogs.length === 0" class="flex flex-col items-center justify-center py-16 text-center">
        <Icon icon="hugeicons:scroll" class="size-12 text-muted-foreground/30 mb-3" />
        <p class="text-muted-foreground text-[13px]">
          {{ paused ? 'Stream is paused.' : 'No logs match the active filters.' }}
        </p>
        <p class="text-muted-foreground/70 text-[12px] mt-1">
          Local daemon logs (~/.owly/logs/daemon.log) and runtime traces (~/.owly/logs/runtime_trace.jsonl) appear here automatically.
        </p>
      </div>

      <div v-else class="max-w-full overflow-x-auto" role="region" aria-label="Log entries" tabindex="0">
        <div class="grid min-w-[700px] grid-cols-[118px_68px_138px_138px_1fr] gap-4 px-4 py-2.5 text-[12px] font-medium text-muted-foreground border-b border-border/40">
          <div>Time</div>
          <div>Level</div>
          <div>Source</div>
          <div>Type</div>
          <div>Message</div>
        </div>

        <div
          v-for="log in filteredLogs"
          :key="log.id"
          class="border-b border-border/20 last:border-b-0"
          data-testid="log-entry-row"
        >
          <button
            type="button"
            class="w-full text-left grid min-w-[700px] grid-cols-[118px_68px_138px_138px_1fr] gap-4 px-4 py-2.5 items-center text-[13px] hover:bg-card/40 transition-colors"
            :aria-expanded="expandedId === log.id"
            @click="toggleExpand(log.id)"
          >
            <div class="text-muted-foreground text-[11px] font-mono">
              <span class="text-muted-foreground/60 mr-1">{{ formatDate(log.timestamp) }}</span>
              {{ formatTimestamp(log.timestamp) }}
            </div>

            <div>
              <span class="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide" :class="levelColor(log.level)">
                <Icon :icon="levelIcon(log.level)" class="size-3" />
                {{ log.level }}
              </span>
            </div>

            <div class="flex items-center gap-1.5 min-w-0">
              <span
                class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border shrink-0"
                :class="originBadgeClass(log.origin)"
              >
                {{ originLabel(log.origin) }}
              </span>
              <span class="text-muted-foreground text-[12px] truncate" :title="log.source">
                {{ log.source }}
              </span>
            </div>

            <div class="text-muted-foreground text-[12px] font-mono truncate" :title="log.type">
              {{ log.type }}
            </div>

            <div class="text-foreground font-mono text-[12px] truncate" :title="log.message">
              {{ log.message }}
            </div>
          </button>

          <div
            v-if="expandedId === log.id"
            class="px-4 pb-3 pt-1 bg-card/30 border-t border-border/20 space-y-2"
            data-testid="log-entry-details"
          >
            <div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span class="font-mono">{{ log.timestamp.toISOString() }} · {{ log.origin }}/{{ log.source }} · {{ log.type }}</span>
              <button
                type="button"
                class="px-2 py-0.5 rounded border border-border/60 hover:bg-card text-foreground text-[11px]"
                @click.stop="copySingleEntry(log)"
              >
                {{ copiedState === 'entry' ? 'Copied' : 'Copy entry' }}
              </button>
            </div>
            <pre class="text-[12px] font-mono text-foreground whitespace-pre-wrap break-all select-text">{{ log.message }}</pre>
            <pre
              v-if="log.details !== undefined"
              class="text-[11px] font-mono text-sky-200/90 bg-background/80 border border-border/40 rounded-lg p-2.5 overflow-x-auto select-text"
            >{{ formatPrettyJson(log.details) }}</pre>
          </div>
        </div>
      </div>

      <div class="mt-4 text-[11px] text-muted-foreground flex items-center justify-between">
        <span>{{ filteredLogs.length }} of {{ logs.length }} entries</span>
        <span v-if="!autoScroll">Auto-scroll paused</span>
      </div>
    </div>
  </div>
</template>
