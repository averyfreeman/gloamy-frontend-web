import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('@iconify/vue', () => ({
  Icon: {
    name: 'Icon',
    template: '<span />',
  },
}))

import HistoryPage from '@/pages/history.vue'
import appRouter from '@/router'
import { useAuthStore } from '@/stores/auth'
import { useCoworkStore } from '@/stores/cowork'

function buildTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/history', name: 'history', component: HistoryPage },
      { path: '/cowork', name: 'cowork', component: { template: '<div data-testid="cowork-view" />' } },
    ],
  })
}

async function flushUi() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

describe('dedicated /history page', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    host.remove()
  })

  it('registers /history route with shared access enabled', () => {
    const resolved = appRouter.resolve('/history')
    expect(resolved.name).toBe('history')
    expect(resolved.meta.title).toBe('History')
    expect(resolved.meta.shared).toBe(true)
  })

  it('renders master-detail transcripts with zero chat box and sends selected text to Chat', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = buildTestRouter()
    await router.push('/history')
    await router.isReady()

    const auth = useAuthStore()
    auth.fetchWithAuth = vi.fn(async (path: string) => {
      if (path === '/api/history') {
        return {
          history: [
            {
              id: 'thread-sms',
              title: 'Build a Gmail to SMS connector in Rust',
              preview: 'Build a Gmail to SMS connector in Rust\nAssistant: Use IMAP IDLE with keyword filters.',
              updated_at: '2026-12-11T16:00:00Z',
              created_at: '2026-12-11T15:55:00Z',
              message_count: 2,
            },
            {
              id: 'thread-roles',
              title: 'Tell me which roles you are capable of emulating',
              preview: 'Tell me which roles you are capable of emulating\nAssistant: Engineering, Product, Finance...',
              updated_at: '2026-12-11T14:00:00Z',
              created_at: '2026-12-11T13:55:00Z',
              message_count: 2,
            },
          ],
        }
      }
      if (path === '/api/session/thread-sms') {
        return {
          thread_id: 'thread-sms',
          messages: [
            { role: 'user', content: 'Build a Gmail to SMS connector in Rust' },
            { role: 'assistant', content: 'Use IMAP IDLE with keyword filters for trash, spam, and ignore.' },
          ],
        }
      }
      return { thread_id: 'thread-roles', messages: [] }
    }) as typeof auth.fetchWithAuth

    const app = createApp(HistoryPage)
    app.use(pinia)
    app.use(router)
    app.mount(host)

    await flushUi()

    // Zero chat composer boxes on /history.
    expect(host.querySelectorAll('textarea')).toHaveLength(0)

    // Clean titles and previews render without [Memory context].
    expect(host.textContent).toContain('Build a Gmail to SMS connector in Rust')
    expect(host.textContent).toContain('Use IMAP IDLE with keyword filters')
    expect(host.textContent).not.toContain('[Memory context]')

    // Search filters list down to matching conversation.
    const searchInput = host.querySelector<HTMLInputElement>('input[type="search"]')
    expect(searchInput).not.toBeNull()
    searchInput!.value = 'emulating'
    searchInput!.dispatchEvent(new Event('input'))
    await flushUi()

    expect(host.textContent).toContain('Tell me which roles you are capable of emulating')
    expect(host.textContent).not.toContain('Use IMAP IDLE with keyword filters.')

    searchInput!.value = ''
    searchInput!.dispatchEvent(new Event('input'))
    await flushUi()

    // Button starts disabled with helpful fallback tooltip before text selection.
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="send-selection-to-chat"]')
    expect(sendBtn).not.toBeNull()
    expect(sendBtn!.disabled).toBe(true)
    expect(sendBtn!.title).toContain('Highlight text')

    // Simulate selecting text inside the transcript viewer.
    const transcriptEl = host.querySelector('article div.select-text')
    expect(transcriptEl).not.toBeNull()
    vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      anchorNode: transcriptEl!.firstChild,
      focusNode: transcriptEl!.firstChild,
      toString: () => 'IMAP IDLE with keyword filters',
      removeAllRanges: vi.fn(),
    } as unknown as Selection)

    document.dispatchEvent(new Event('selectionchange'))
    await flushUi()

    expect(sendBtn!.disabled).toBe(false)
    sendBtn!.click()
    await flushUi()

    const coworkStore = useCoworkStore()
    expect(coworkStore.draftMessage).toBe('IMAP IDLE with keyword filters')
    expect(router.currentRoute.value.path).toBe('/cowork')

    app.unmount()
  })
})
