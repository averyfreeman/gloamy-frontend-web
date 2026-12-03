import { describe, expect, it } from 'vitest'
import { isLocalUiForApi } from '@/lib/local-access'

describe('isLocalUiForApi', () => {
  it('accepts local web UI and loopback API origins on independent ports', () => {
    expect(isLocalUiForApi('http://localhost:1420/', 'http://127.0.0.1:42617', false)).toBe(true)
    expect(isLocalUiForApi('http://127.0.0.1:5173/', '', false)).toBe(true)
    expect(isLocalUiForApi('http://localhost:5173/', 'http://127.255.0.1:42617', false)).toBe(true)
  })

  it('accepts the Linux Tauri origin only for a desktop runtime and loopback API', () => {
    expect(isLocalUiForApi('tauri://localhost/index.html', 'http://127.0.0.1:42617', true)).toBe(true)
    expect(isLocalUiForApi('tauri://localhost/index.html', 'http://127.0.0.1:42617', false)).toBe(false)
  })

  it('requires both the UI page and API target to be local', () => {
    expect(isLocalUiForApi('https://ui.example/', 'http://127.0.0.1:42617', false)).toBe(false)
    expect(isLocalUiForApi('http://localhost:5173/', 'https://daemon.example', false)).toBe(false)
  })

  it('rejects lookalike localhost hostnames', () => {
    expect(isLocalUiForApi('http://localhost.evil.example/', 'http://127.0.0.1:42617', false)).toBe(false)
    expect(isLocalUiForApi('http://127.0.0.1.evil.example/', '', false)).toBe(false)
  })
})
