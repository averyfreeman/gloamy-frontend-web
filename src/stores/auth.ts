import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { apiFetch, pair as pairRequest, UnauthorizedError } from '@/lib/api'
import { getDaemonStatus, isDesktopApp, type DesktopRuntime } from '@/lib/desktop'
import { isLocalUiForApi } from '@/lib/local-access'
import { WebStore } from '@/lib/storage'

const store = new WebStore('auth.json')

const TOKEN_KEY = 'token'
const BASE_URL_KEY = 'api_base_url'
// Empty string means same-origin: requests go to /api and /pair on the page's
// own host, which the dev server (and any reverse proxy in front of a hosted
// build) forwards to the daemon. Set VITE_GLOAMY_API_BASE to talk to a daemon
// on another origin -- that origin must then allow this one via CORS.
export const DEFAULT_BASE_URL = (import.meta.env.VITE_GLOAMY_API_BASE as string | undefined) ?? ''

export type AuthState = 'unknown' | 'checking' | 'authenticated' | 'unauthenticated' | 'unreachable'

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(null)
  // Host-owner settings tokens stay in memory and are never written beside an employee token.
  const ownerToken = ref<string | null>(null)
  const baseUrl = ref<string>(DEFAULT_BASE_URL)
  const isLoaded = ref(false)
  const authState = ref<AuthState>('unknown')
  const localAccess = ref(false)
  const sharedSession = ref(false)
  const desktopRuntime = ref<DesktopRuntime | null>(null)

  const isAuthenticated = computed(() => authState.value === 'authenticated')

  async function load() {
    if (isLoaded.value)
      return

    if (isDesktopApp) {
      try {
        desktopRuntime.value = await getDaemonStatus()
        baseUrl.value = desktopRuntime.value.api_base_url ?? ''
      }
      catch (error) {
        desktopRuntime.value = {
          ready: false,
          api_base_url: null,
          desktop_managed: false,
          error: error instanceof Error ? error.message : 'Unable to connect to the desktop daemon manager.',
        }
      }
    }

    try {
      const storedToken = await store.get<string>(TOKEN_KEY)
      if (typeof storedToken === 'string' && storedToken.trim().length > 0)
        token.value = storedToken

      if (!isDesktopApp) {
        const storedBaseUrl = await store.get<string>(BASE_URL_KEY)
        if (typeof storedBaseUrl === 'string' && storedBaseUrl.trim().length > 0)
          baseUrl.value = storedBaseUrl
      }
    }
    catch (error) {
      console.error('Failed to load auth state:', error)
    }

    await refreshAccess()

    isLoaded.value = true
  }

  async function tryLocalAccess(): Promise<boolean> {
    if (typeof window === 'undefined'
      || !isLocalUiForApi(window.location.href, baseUrl.value, isDesktopApp)) {
      return false
    }

    authState.value = 'checking'
    try {
      await apiFetch(baseUrl.value, '/api/status')
      localAccess.value = true
      authState.value = 'authenticated'
      return true
    }
    catch (error) {
      localAccess.value = false
      authState.value = error instanceof UnauthorizedError ? 'unauthenticated' : 'unreachable'
      return false
    }
  }

  async function refreshAccess(): Promise<boolean> {
    localAccess.value = false
    if (token.value) {
      const validToken = await validateToken()
      if (validToken || authState.value === 'unreachable')
        return validToken
    }

    if (await tryLocalAccess())
      return true

    if (authState.value !== 'unreachable')
      authState.value = 'unauthenticated'
    return false
  }

  async function validateToken(): Promise<boolean> {
    if (!token.value) {
      localAccess.value = false
      authState.value = 'unauthenticated'
      return false
    }

    authState.value = 'checking'

    try {
      const status = await apiFetch<{ employee_id?: string }>(baseUrl.value, '/api/status', {}, token.value)
      sharedSession.value = typeof status.employee_id === 'string'
      localAccess.value = false
      authState.value = 'authenticated'
      return true
    }
    catch (error) {
      if (error instanceof UnauthorizedError) {
        await clearToken()
        authState.value = 'unauthenticated'
        return false
      }
      authState.value = 'unreachable'
      return false
    }
  }

  async function setBaseUrl(value: string) {
    if (isDesktopApp)
      return

    const nextValue = value.trim() || DEFAULT_BASE_URL
    baseUrl.value = nextValue
    localAccess.value = false
    await store.set(BASE_URL_KEY, nextValue)
    await store.save()
  }

  async function setToken(value: string) {
    token.value = value
    localAccess.value = false
    await store.set(TOKEN_KEY, value)
    await store.save()
    const ok = await validateToken()
    if (!ok) {
      if (authState.value === 'unreachable')
        throw new Error('Daemon unreachable. Check that it is running and the API base URL is correct.')

      throw new Error('Invalid token. Pair again to obtain a valid bearer token.')
    }
  }

  async function clearToken() {
    token.value = null
    sharedSession.value = false
    localAccess.value = false
    await store.set(TOKEN_KEY, '')
    await store.save()
    authState.value = 'unauthenticated'
  }

  async function pair(code: string) {
    const response = await pairRequest(baseUrl.value, code)
    await setToken(response.token)
  }

  async function exchangeOwnerCode(code: string) {
    const session = await apiFetch<{ access_token: string }>(baseUrl.value, '/api/auth/owner/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code.trim() }),
    })
    ownerToken.value = session.access_token
    try {
      await apiFetch(baseUrl.value, '/api/auth/owner/session', {}, ownerToken.value)
    }
    catch (error) {
      ownerToken.value = null
      throw error
    }
  }

  function clearOwnerSession() {
    ownerToken.value = null
  }

  async function logoutOwner() {
    const current = ownerToken.value
    if (!current)
      return
    try {
      await apiFetch(baseUrl.value, '/api/auth/owner/logout', { method: 'POST' }, current)
    }
    finally {
      clearOwnerSession()
    }
  }

  async function fetchWithOwnerAuth<T = unknown>(path: string, options: RequestInit = {}) {
    const current = ownerToken.value
    if (!current)
      throw new Error('Unlock host-owner settings before changing provider credentials.')
    try {
      return await apiFetch<T>(baseUrl.value, path, options, current)
    }
    catch (error) {
      if (error instanceof UnauthorizedError)
        clearOwnerSession()
      throw error
    }
  }

  async function logout() {
    if (sharedSession.value && token.value) {
      await apiFetch(baseUrl.value, '/api/auth/logout', { method: 'POST' }, token.value)
    }
    await clearToken()
  }

  async function fetchWithAuth<T = unknown>(path: string, options: RequestInit = {}) {
    try {
      return await apiFetch<T>(baseUrl.value, path, options, token.value)
    }
    catch (error) {
      if (error instanceof UnauthorizedError) {
        await clearToken()
        window.dispatchEvent(new Event('gloamy-unauthorized'))
      }
      throw error
    }
  }

  return {
    token,
    ownerToken,
    baseUrl,
    isLoaded,
    authState,
    isAuthenticated,
    localAccess,
    sharedSession,
    isDesktopApp,
    desktopRuntime,
    load,
    refreshAccess,
    validateToken,
    setBaseUrl,
    setToken,
    clearToken,
    pair,
    exchangeOwnerCode,
    clearOwnerSession,
    logoutOwner,
    logout,
    fetchWithAuth,
    fetchWithOwnerAuth,
  }
})
