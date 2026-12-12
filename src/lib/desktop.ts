export interface DesktopRuntime {
  ready: boolean
  api_base_url: string | null
  desktop_managed: boolean
  gateway_version?: string | null
  error: string | null
}

interface TauriCore {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>
}

declare global {
  interface Window {
    __TAURI__?: { core: TauriCore }
  }
}

const tauriCore = typeof window === 'undefined' ? undefined : window.__TAURI__?.core

export const isDesktopApp = Boolean(tauriCore)

function resolveTauriCore(): TauriCore | undefined {
  if (typeof window === 'undefined')
    return undefined

  return window.__TAURI__?.core ?? tauriCore
}

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = resolveTauriCore()
  if (!core)
    return Promise.reject(new Error('This command is available only in Owly Desktop.'))

  return core.invoke<T>(command, args)
}

export function getDaemonStatus(): Promise<DesktopRuntime> {
  return invoke<DesktopRuntime>('get_daemon_status')
}

export function requestPairingCode(): Promise<string> {
  return invoke<string>('request_pairing_code')
}

export function getKeepDaemonRunning(): Promise<boolean> {
  return invoke<boolean>('get_keep_daemon_running')
}

export function setKeepDaemonRunning(keepRunning: boolean): Promise<void> {
  return invoke<void>('set_keep_daemon_running', { keepRunning })
}

export function isSafeExternalHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  }
  catch {
    return false
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isSafeExternalHttpUrl(url))
    throw new Error('Only http:// and https:// URLs can be opened externally.')

  const core = resolveTauriCore()
  if (core) {
    await core.invoke<void>('open_external_url', { url })
    return
  }

  if (typeof window !== 'undefined')
    window.open(url, '_blank', 'noopener,noreferrer')
}

export function installDesktopExternalLinkHandler(targetDocument: Document | undefined = typeof document === 'undefined' ? undefined : document): () => void {
  if (!targetDocument || !resolveTauriCore())
    return () => {}

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    const target = event.target as HTMLElement | null
    const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!anchor)
      return

    const href = anchor.getAttribute('href')?.trim()
    if (!href || !isSafeExternalHttpUrl(href))
      return

    const isBlankTarget = anchor.target === '_blank'
    const isDifferentOrigin = typeof window !== 'undefined' && new URL(href).origin !== window.location.origin
    if (!isBlankTarget && !isDifferentOrigin)
      return

    event.preventDefault()
    void openExternalUrl(href).catch((err) => {
      console.warn('Failed to open external URL in desktop shell:', err)
    })
  }

  targetDocument.addEventListener('click', onClick)
  return () => targetDocument.removeEventListener('click', onClick)
}
