import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn<typeof fetch>()
const setPageUrl = (url: string) => (window as unknown as {
  happyDOM: { setURL: (url: string) => void }
}).happyDOM.setURL(url)

async function createAuthStore() {
  vi.resetModules()
  const { createPinia, setActivePinia } = await import('pinia')
  const { useAuthStore } = await import('@/stores/auth')
  setActivePinia(createPinia())
  return useAuthStore()
}

describe('auth store', () => {
  beforeEach(() => {
    localStorage.clear()
    setPageUrl('http://localhost:3000/')
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads a stored token and validates it with the daemon', async () => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
    fetchMock.mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }))
    const auth = await createAuthStore()

    await auth.load()

    expect(auth.isLoaded).toBe(true)
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.authState).toBe('authenticated')
    const [, options] = fetchMock.mock.calls[0]
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer test-token')
  })

  it('clears a rejected token and completes loading as unauthenticated', async () => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'expired-token', api_base_url: 'https://daemon.example' }))
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    const auth = await createAuthStore()

    await auth.load()

    expect(auth.isLoaded).toBe(true)
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.authState).toBe('unauthenticated')
    expect(auth.token).toBeNull()
    expect(JSON.parse(localStorage.getItem('gloamy:auth.json') ?? '{}')).toEqual({
      token: '',
      api_base_url: 'https://daemon.example',
    })
  })

  it('uses token-free access for a local UI and local daemon', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }))
    const auth = await createAuthStore()

    await auth.load()

    expect(auth.authState).toBe('authenticated')
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.localAccess).toBe(true)
    expect(auth.token).toBeNull()
    expect(localStorage.getItem('gloamy:auth.json')).toBeNull()
    expect(fetchMock).toHaveBeenCalledOnce()
    const [, options] = fetchMock.mock.calls[0]
    expect(new Headers(options?.headers).has('Authorization')).toBe(false)
  })

  it('does not probe without a token when the local UI targets a remote daemon', async () => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ api_base_url: 'https://daemon.example' }))
    const auth = await createAuthStore()

    await auth.load()

    expect(auth.authState).toBe('unauthenticated')
    expect(auth.localAccess).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back to local access when a saved token is rejected locally', async () => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'expired-token' }))
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }))
    const auth = await createAuthStore()

    await auth.load()

    expect(auth.authState).toBe('authenticated')
    expect(auth.localAccess).toBe(true)
    expect(auth.token).toBeNull()
  })

  it('does not request local access for a remote UI origin', async () => {
    setPageUrl('https://ui.example/')
    fetchMock.mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }))
    const auth = await createAuthStore()

    await auth.load()

    expect(auth.authState).toBe('unauthenticated')
    expect(auth.localAccess).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
