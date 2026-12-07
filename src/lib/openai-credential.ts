export type OpenAiCredentialSource = 'none' | 'config' | 'environment'
export type OpenAiCredentialVerificationStatus
  = 'not_configured' | 'verified' | 'invalid_credential' | 'insufficient_permissions' | 'unavailable'

export interface OpenAiApiCredentialStatus {
  configured: boolean
  source: OpenAiCredentialSource
  selected: boolean
  stored: boolean
}

export interface OpenAiApiCredentialVerification {
  status: OpenAiCredentialVerificationStatus
  source?: OpenAiCredentialSource
  selected?: boolean
}

export type OpenAiApiCredentialState
  = 'unconfigured' | 'configured' | 'selected' | 'verified' | 'invalid' | 'insufficient_permissions' | 'unavailable'

export type OpenAiCredentialRequest = <T = unknown>(path: string, options?: RequestInit) => Promise<T>

export function openAiCredentialRequest<T>(
  sharedSession: boolean,
  employeeRequest: OpenAiCredentialRequest,
  ownerRequest: OpenAiCredentialRequest,
  path: string,
  options?: RequestInit,
): Promise<T> {
  const request = sharedSession ? ownerRequest : employeeRequest
  return request<T>(path, options)
}

export function openAiApiCredentialState(
  credential: OpenAiApiCredentialStatus | null,
  verification: OpenAiApiCredentialVerification | null,
): OpenAiApiCredentialState {
  if (!credential?.configured)
    return 'unconfigured'
  if (verification?.status === 'verified')
    return 'verified'
  if (verification?.status === 'invalid_credential')
    return 'invalid'
  if (verification?.status === 'insufficient_permissions')
    return 'insufficient_permissions'
  if (verification?.status === 'unavailable')
    return 'unavailable'
  return credential.selected ? 'selected' : 'configured'
}

export function verifyOpenAiApiCredential<T>(
  request: (path: string, options?: RequestInit) => Promise<T>,
): Promise<T> {
  return request('/api/integrations/openai-api/credential/verify', { method: 'POST' })
}
