import { describe, expect, it } from 'vitest'
import router from '@/router'

describe('settings navigation', () => {
  it('opens Providers at /settings/providers and keeps /settings/models alias in shared mode', () => {
    const providers = router.resolve('/settings/providers')
    const legacyModels = router.resolve('/settings/models')
    expect(providers.meta.shared).toBe(true)
    expect(providers.meta.title).toBe('Providers')
    expect(legacyModels.name).toBe('settings-models')
    expect(legacyModels.meta.shared).toBe(true)
    expect(legacyModels.meta.title).toBe('Providers')
  })

  it('keeps local Memory and Connections as separate panes', () => {
    expect(router.resolve('/settings/memory').name).toBe('settings-memory')
    expect(router.resolve('/settings/connections').name).toBe('settings-connections')
  })
})
