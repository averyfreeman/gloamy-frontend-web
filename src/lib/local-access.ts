function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === '::1')
    return true

  const octets = host.split('.').map(Number)
  return octets.length === 4
    && octets[0] === 127
    && octets.every(octet => Number.isInteger(octet) && octet >= 0 && octet <= 255)
}

function isLocalUiPage(url: URL, isDesktopApp: boolean): boolean {
  if (isDesktopApp && url.protocol === 'tauri:' && url.hostname.toLowerCase() === 'localhost')
    return true

  return (url.protocol === 'http:' || url.protocol === 'https:')
    && isLoopbackHostname(url.hostname)
}

function isLoopbackApi(url: URL): boolean {
  return (url.protocol === 'http:' || url.protocol === 'https:')
    && isLoopbackHostname(url.hostname)
}

/** True only when both the UI page and its selected API endpoint are local. */
export function isLocalUiForApi(
  pageHref: string,
  apiBaseUrl: string,
  isDesktopApp: boolean,
): boolean {
  try {
    const page = new URL(pageHref)
    const api = new URL(apiBaseUrl.trim() || page.href, page.href)
    return isLocalUiPage(page, isDesktopApp) && isLoopbackApi(api)
  }
  catch {
    return false
  }
}
