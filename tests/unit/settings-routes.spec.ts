import { describe, expect, it } from 'vitest'
import router from '@/router'

describe('settings navigation', () => {
  it('keeps the Integrations bookmark and opens Models in shared mode', () => {
    const legacy = router.getRoutes().find(route => route.path === '/integrations')
    expect(legacy?.redirect).toBe('/settings/models')
    expect(router.resolve('/settings/models').meta.shared).toBe(true)
  })

  it('keeps local Memory and Connections as separate panes', () => {
    expect(router.resolve('/settings/memory').name).toBe('settings-memory')
    expect(router.resolve('/settings/connections').name).toBe('settings-connections')
  })
})
