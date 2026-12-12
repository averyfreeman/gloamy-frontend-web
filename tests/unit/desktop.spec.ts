import { afterEach, describe, expect, it, vi } from 'vitest'

describe('desktop bridge', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, '__TAURI__')
    vi.resetModules()
  })

  it('reports daemon status and pairing through typed commands', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'get_daemon_status') {
        return {
          ready: true,
          api_base_url: 'http://127.0.0.1:42617',
          desktop_managed: true,
          gateway_version: '0.2.2',
          error: null,
        }
      }
      return '123456'
    })
    Object.defineProperty(window, '__TAURI__', {
      configurable: true,
      value: { core: { invoke } },
    })

    const desktop = await import('@/lib/desktop')
    expect(desktop.isDesktopApp).toBe(true)
    expect((await desktop.getDaemonStatus()).gateway_version).toBe('0.2.2')
    expect(await desktop.requestPairingCode()).toBe('123456')
    expect(invoke).toHaveBeenCalledWith('get_daemon_status', undefined)
    expect(invoke).toHaveBeenCalledWith('request_pairing_code', undefined)
  })

  it('opens safe external URLs through Tauri in desktop mode and rejects unsafe schemes', async () => {
    const invoke = vi.fn(async () => undefined)
    Object.defineProperty(window, '__TAURI__', {
      configurable: true,
      value: { core: { invoke } },
    })

    const desktop = await import('@/lib/desktop')
    await desktop.openExternalUrl('https://auth.openai.com/codex/device')
    expect(invoke).toHaveBeenCalledWith('open_external_url', {
      url: 'https://auth.openai.com/codex/device',
    })

    await expect(desktop.openExternalUrl('javascript:alert(1)')).rejects.toThrow(/http:\/\/ and https:\/\//)
    await expect(desktop.openExternalUrl('file:///etc/passwd')).rejects.toThrow(/http:\/\/ and https:\/\//)
  })

  it('intercepts target=_blank external anchor clicks in desktop mode', async () => {
    const invoke = vi.fn(async () => undefined)
    Object.defineProperty(window, '__TAURI__', {
      configurable: true,
      value: { core: { invoke } },
    })

    const desktop = await import('@/lib/desktop')
    const cleanup = desktop.installDesktopExternalLinkHandler(document)
    const link = document.createElement('a')
    link.href = 'https://auth.openai.com/codex/device'
    link.target = '_blank'
    document.body.appendChild(link)

    try {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      link.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      expect(invoke).toHaveBeenCalledWith('open_external_url', {
        url: 'https://auth.openai.com/codex/device',
      })
    }
    finally {
      cleanup()
      link.remove()
    }
  })
})
