import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import LogsPage from '@/pages/logs.vue'

vi.mock('@iconify/vue', () => ({
  Icon: {
    name: 'Icon',
    props: ['icon'],
    template: '<span />',
  },
}))

const mockFetchWithAuth = vi.fn()

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    fetchWithAuth: mockFetchWithAuth,
    verifyStreamGateway: vi.fn(),
    baseUrl: 'http://127.0.0.1:42617',
    token: 'test-token',
  }),
}))

vi.mock('@/lib/sse', () => ({
  SSEClient: class {
    onConnect: (() => void) | null = null
    onError: ((err: unknown) => void) | null = null
    onEvent: ((event: unknown) => void) | null = null
    connect() {}
    disconnect() {}
  },
}))

const sampleLogs = [
  {
    id: 'daemon_log-0',
    timestamp: '2026-12-12T10:00:01.000Z',
    level: 'info',
    source: 'daemon',
    origin: 'daemon',
    type: 'daemon_log',
    message: '2026-12-12T10:00:01Z INFO owlyd: Gateway listening on 127.0.0.1:42617',
  },
  {
    id: 'daemon_log-1',
    timestamp: '2026-12-12T10:00:02.000Z',
    level: 'debug',
    source: 'daemon',
    origin: 'daemon',
    type: 'daemon_log',
    message: '2026-12-12T10:00:02Z DEBUG owly::gateway: Loaded 9 domain skill profiles',
  },
  {
    id: 'trace-evt-1',
    timestamp: '2026-12-12T10:00:03.000Z',
    level: 'info',
    source: 'planner',
    origin: 'runtime_trace',
    type: 'triage_decision',
    message: 'Triage resolved AutoRun -> engineering-analytics (requested: any, buckets: 1)',
    details: { resolved_role: 'engineering-analytics', bucket_count: 1 },
  },
  {
    id: 'trace-evt-2',
    timestamp: '2026-12-12T10:00:04.000Z',
    level: 'error',
    source: 'api_chat',
    origin: 'runtime_trace',
    type: 'llm_turn_error',
    message: 'Upstream request timed out',
    details: { duration_ms: 30012 },
  },
]

describe('Diagnostics Logs Page', () => {
  let host: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    setActivePinia(createPinia())
    mockFetchWithAuth.mockReset()
    mockFetchWithAuth.mockResolvedValue({ logs: sampleLogs })
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  async function mountPage() {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(LogsPage)
    app.mount(host)
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()
    return host
  }

  it('renders daemon logs and runtime trace events with level and source filtering', async () => {
    const el = await mountPage()
    expect(mockFetchWithAuth).toHaveBeenCalledWith('/api/logs?limit=500')
    expect(el.querySelectorAll('[data-testid="log-entry-row"]').length).toBe(4)

    // Filter to Runtime Trace only
    ;(el.querySelector('[data-testid="source-filter-runtime_trace"]') as HTMLButtonElement).click()
    await nextTick()
    expect(el.querySelectorAll('[data-testid="log-entry-row"]').length).toBe(2)

    // Filter to ERROR level within Runtime Trace
    ;(el.querySelector('[data-testid="level-filter-error"]') as HTMLButtonElement).click()
    await nextTick()
    const rows = el.querySelectorAll('[data-testid="log-entry-row"]')
    expect(rows.length).toBe(1)
    expect(rows[0].textContent).toContain('llm_turn_error')

    // Click row to expand structured details
    ;(rows[0].querySelector('button') as HTMLButtonElement).click()
    await nextTick()
    const details = el.querySelector('[data-testid="log-entry-details"]')
    expect(details).not.toBeNull()
    expect(details?.textContent).toContain('"duration_ms": 30012')
  })

  it('copies filtered logs to clipboard and updates button feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const el = await mountPage()
    const copyBtn = el.querySelector('[data-testid="copy-logs-btn"]') as HTMLButtonElement
    copyBtn.click()
    await Promise.resolve()
    await nextTick()

    expect(writeText).toHaveBeenCalledTimes(1)
    const copiedPayload = writeText.mock.calls[0][0] as string
    expect(copiedPayload).toContain('Gateway listening on 127.0.0.1:42617')
    expect(copiedPayload).toContain('triage_decision')
    expect(copyBtn.textContent?.trim()).toBe('Copied')
  })
})
