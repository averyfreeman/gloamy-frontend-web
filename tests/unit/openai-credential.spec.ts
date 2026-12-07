import { describe, expect, it, vi } from 'vitest'
import {
  openAiCredentialRequest,
  openAiApiCredentialState,
  verifyOpenAiApiCredential,
  type OpenAiApiCredentialStatus,
} from '@/lib/openai-credential'

const configured: OpenAiApiCredentialStatus = {
  configured: true,
  source: 'config',
  selected: true,
  stored: true,
}

describe('OpenAI API credential state', () => {
  it('distinguishes configured, selected, verified, invalid, and unavailable credentials', () => {
    expect(openAiApiCredentialState({ ...configured, configured: false, source: 'none' }, null))
      .toBe('unconfigured')
    expect(openAiApiCredentialState({ ...configured, selected: false }, null)).toBe('configured')
    expect(openAiApiCredentialState(configured, null)).toBe('selected')
    expect(openAiApiCredentialState(configured, { status: 'verified' })).toBe('verified')
    expect(openAiApiCredentialState(configured, { status: 'invalid_credential' })).toBe('invalid')
    expect(openAiApiCredentialState(configured, { status: 'insufficient_permissions' }))
      .toBe('insufficient_permissions')
    expect(openAiApiCredentialState(configured, { status: 'unavailable' })).toBe('unavailable')
  })

  it('verifies through the shared OpenAPI operation without sending key material', async () => {
    const request = vi.fn().mockResolvedValue({ status: 'verified' })

    await verifyOpenAiApiCredential(request)

    expect(request).toHaveBeenCalledWith(
      '/api/integrations/openai-api/credential/verify',
      { method: 'POST' },
    )
  })

  it('uses employee authentication for local credential changes', async () => {
    const employeeRequest = vi.fn().mockResolvedValue({ configured: true })
    const ownerRequest = vi.fn().mockResolvedValue({ configured: true })

    await openAiCredentialRequest(false, employeeRequest, ownerRequest, '/credential', { method: 'PUT' })

    expect(employeeRequest).toHaveBeenCalledWith('/credential', { method: 'PUT' })
    expect(ownerRequest).not.toHaveBeenCalled()
  })

  it('uses host-owner authentication for shared credential changes', async () => {
    const employeeRequest = vi.fn().mockResolvedValue({ configured: true })
    const ownerRequest = vi.fn().mockResolvedValue({ configured: true })

    await openAiCredentialRequest(true, employeeRequest, ownerRequest, '/credential', { method: 'PUT' })

    expect(ownerRequest).toHaveBeenCalledWith('/credential', { method: 'PUT' })
    expect(employeeRequest).not.toHaveBeenCalled()
  })
})
