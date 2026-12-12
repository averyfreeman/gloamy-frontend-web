import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import MemoryBackendSettings from '@/components/MemoryBackendSettings.vue'
import { useAuthStore } from '@/stores/auth'

async function flushUi() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

describe('MemoryBackendSettings', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    host.remove()
  })

  it('uses "Storage backend" label and disables unavailable lucid option with PATH notice', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/settings/memory', component: MemoryBackendSettings }],
    })
    await router.push('/settings/memory')
    await router.isReady()

    const auth = useAuthStore()
    auth.fetchWithAuth = vi.fn(async () => ({
      configured_backend: 'sqlite',
      running_backend: 'sqlite',
      backend_options: ['sqlite', 'lucid', 'markdown', 'none'],
      backend_availability: [
        { key: 'sqlite', available: true },
        { key: 'lucid', available: false, reason: 'Not installed on PATH' },
        { key: 'markdown', available: true },
        { key: 'none', available: true },
      ],
      revision: 'rev-1',
      restart_required: false,
    })) as typeof auth.fetchWithAuth

    const app = createApp(MemoryBackendSettings)
    app.use(pinia)
    app.use(router)
    app.mount(host)
    await flushUi()

    const details = host.querySelector<HTMLDetailsElement>('details')!
    details.open = true
    details.dispatchEvent(new Event('toggle'))
    await flushUi()

    expect(host.textContent).toContain('Storage backend')
    expect(host.textContent).not.toContain('Stored backend')
    expect(host.textContent).toContain('Not installed on PATH')

    const lucidOption = host.querySelector<HTMLOptionElement>('option[value="lucid"]')
    expect(lucidOption).not.toBeNull()
    expect(lucidOption!.disabled).toBe(true)

    const sqliteOption = host.querySelector<HTMLOptionElement>('option[value="sqlite"]')
    expect(sqliteOption!.disabled).toBe(false)

    app.unmount()
  })
})
