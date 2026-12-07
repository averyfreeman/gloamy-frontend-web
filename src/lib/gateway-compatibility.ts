import { info } from '../../docs/openapi.json'
import { apiFetch } from './api'

const versionPattern = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/

export const expectedApiBand = info.version.split('.').slice(0, 2).join('.')

export async function verifyGatewayApi(baseUrl: string): Promise<void> {
  let document: { openapi?: unknown; paths?: unknown; info?: { version?: unknown } } | null
  try {
    document = await apiFetch(baseUrl, '/api/openapi.json', {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
  }
  catch {
    throw new Error(`Could not verify the gateway API. Check the daemon address and retry. Expected ${expectedApiBand}.x.`)
  }

  const version = document?.info?.version
  const parsed = typeof version === 'string' ? versionPattern.exec(version) : null
  if (
    typeof document?.openapi !== 'string'
    || !/^3\.1\.[0-9]+$/.test(document.openapi)
    || typeof document.paths !== 'object'
    || document.paths === null
    || Array.isArray(document.paths)
    || !parsed
  ) {
    throw new Error(`The gateway did not return a valid OpenAPI contract. Expected API ${expectedApiBand}.x.`)
  }

  if (`${parsed[1]}.${parsed[2]}` !== expectedApiBand)
    throw new Error(`Gateway API ${version} is incompatible. This UI requires ${expectedApiBand}.x.`)
}
