import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

vi.mock('@iconify/vue', () => ({
  Icon: {
    name: 'Icon',
    template: '<span />',
  },
}))

import {
  executePlannerStepChat,
  MANUAL_ROLE_OPTIONS,
  normalizeRoleMode,
  requestPromptTriage,
  type TriageResponse,
} from '@/lib/triage'
import PlannerPage from '@/pages/planner.vue'
import { useAuthStore } from '@/stores/auth'
import { usePlannerStore } from '@/stores/planner'

async function flushUi() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

function makeSplitTriage(prompt: string): TriageResponse {
  return {
    schema_version: 'owly.handoff.batch.v1',
    tier: 'auto_split',
    headline: 'Recommended sequence: 2 focused steps',
    subheadline: 'Run all steps in order with one click.',
    role_mode_requested: 'any',
    resolved_role: 'engineering-analytics',
    role_confidence: 0.9,
    used_fallback_default: false,
    audience_clash: false,
    active_buckets: [
      {
        id: 'engineering-analytics',
        label: 'Engineering Analytics',
        short_label: 'Engineering Analytics',
        audience: 'internal',
        auto_role: 'engineering-analytics',
      },
      {
        id: 'finance',
        label: 'Finance',
        short_label: 'Finance',
        audience: 'internal',
        auto_role: 'finance',
      },
    ],
    active_focus_bucket: 'engineering-analytics',
    estimated_total_tokens: 1800,
    token_cap: 10000,
    overload_reasons: [],
    spans: [],
    omission_spans: [],
    trimmed_prompt: prompt,
    suggested_chain: [
      {
        id: 'chain-engineering-analytics',
        bucket_id: 'engineering-analytics',
        title: 'Engineering Analytics',
        short_label: 'Engineering Analytics',
        audience: 'internal',
        auto_role: 'engineering-analytics',
        enabled: true,
        is_prerequisite: true,
        source_excerpts: [prompt],
        compiled_prompt_markdown: `## Objective\n${prompt}`,
        attached_skills: [],
        attached_plugins: [],
        attached_mcp: [],
        estimated_tokens: 900,
      },
      {
        id: 'chain-finance',
        bucket_id: 'finance',
        title: 'Finance',
        short_label: 'Finance',
        audience: 'internal',
        auto_role: 'finance',
        enabled: true,
        is_prerequisite: false,
        source_excerpts: [prompt],
        compiled_prompt_markdown: `## Objective\n${prompt}`,
        attached_skills: [],
        attached_plugins: [],
        attached_mcp: [],
        estimated_tokens: 900,
      },
    ],
    catalog_backed: false,
  }
}

describe('planner store, unified 9 profiles, reasoning effort, and step-back send', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    window.sessionStorage.clear()
    setActivePinia(createPinia())
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    host.remove()
  })

  it('persists prompt, canonical role override, reasoning effort, and step across store remounts', async () => {
    const store = usePlannerStore()
    store.updatePrompt('Build a self-hosted Gmail to SMS Android connector in Rust.')
    store.setRoleMode('engineering-lead')
    store.setReasoningEffort('xhigh')
    store.guidedStep = 2
    await nextTick()

    expect(store.roleMode).toBe('engineering-analytics')

    setActivePinia(createPinia())
    const restored = usePlannerStore()
    expect(restored.rawPrompt).toBe('Build a self-hosted Gmail to SMS Android connector in Rust.')
    expect(restored.roleMode).toBe('engineering-analytics')
    expect(restored.reasoningEffort).toBe('xhigh')
    expect(restored.guidedStep).toBe(2)
  })

  it('exposes all 9 canonical domain_profiles.json roles and serializes canonical role_mode + reasoning_effort', async () => {
    expect(MANUAL_ROLE_OPTIONS.map(o => o.id)).toEqual([
      'strategy-operations',
      'finance',
      'people-productivity',
      'product-delivery',
      'engineering-analytics',
      'research-industry',
      'marketing-sales',
      'legal-quality',
      'documents-presentation',
    ])
    expect(normalizeRoleMode('engineering-lead')).toBe('engineering-analytics')
    expect(normalizeRoleMode('marketing-director')).toBe('marketing-sales')

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/triage')) {
        return new Response(JSON.stringify({ schema_version: 'owly.handoff.batch.v1', resolved_role: 'engineering-analytics' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ response: 'ok', model: 'gpt-5.3-codex', thread_id: 'thr-1', reasoning_effort: 'high' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    await requestPromptTriage('http://127.0.0.1:42617', 'tok', {
      prompt: 'Build Gmail to SMS connector',
      role_mode: 'engineering-lead',
    })
    const triageBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body ?? '{}'))
    expect(triageBody.role_mode).toBe('engineering-analytics')

    await executePlannerStepChat('http://127.0.0.1:42617', 'tok', 'Compile step', null, 'high')
    const chatBody = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body ?? '{}'))
    expect(chatBody.reasoning_effort).toBe('high')
  })

  it('always re-runs triage cleanly when going back any number of steps and clicking Send Prompt', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const auth = useAuthStore()
    auth.baseUrl = 'http://127.0.0.1:42617'
    auth.token = 'tok'

    const triageCalls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      triageCalls.push(body.prompt)
      return new Response(JSON.stringify(makeSplitTriage(body.prompt)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const app = createApp(PlannerPage)
    app.use(pinia)
    app.mount(host)
    await flushUi()

    const store = usePlannerStore()

    // Guided mode has all 9 roles + reasoning effort selector.
    const roleSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Manually select role"]')
    expect(roleSelect).not.toBeNull()
    expect(roleSelect!.options.length).toBe(10) // "Manually select role" + 9 canonical profiles

    const effortSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Planner reasoning effort"]')
    expect(effortSelect).not.toBeNull()

    // Step 1 -> Send Prompt -> Step 2
    store.updatePrompt('First developer request with budget')
    await flushUi()
    host.querySelector<HTMLButtonElement>('[data-testid="planner-send-prompt"]')!.click()
    await flushUi()
    expect(triageCalls).toEqual(['First developer request with budget'])
    expect(store.guidedStep).toBe(2)

    // Go back via "← Edit Manually" -> edit -> Send Prompt -> Step 2 again
    const editBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Edit Manually'))
    expect(editBtn).toBeDefined()
    editBtn!.click()
    await flushUi()
    expect(store.guidedStep).toBe(1)

    store.updatePrompt('Second edited developer request')
    await flushUi()
    host.querySelector<HTMLButtonElement>('[data-testid="planner-send-prompt"]')!.click()
    await flushUi()
    expect(triageCalls).toEqual([
      'First developer request with budget',
      'Second edited developer request',
    ])
    expect(store.guidedStep).toBe(2)

    // Simulate reaching Step 4, jumping back directly via step 1 pill, and clicking Send Prompt
    store.guidedStep = 4
    await flushUi()
    const step1Pill = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Describe Goal'))
    expect(step1Pill).toBeDefined()
    step1Pill!.click()
    await flushUi()
    expect(store.guidedStep).toBe(1)

    store.updatePrompt('Third prompt after jumping back from Step 4')
    await flushUi()
    host.querySelector<HTMLButtonElement>('[data-testid="planner-send-prompt"]')!.click()
    await flushUi()
    expect(triageCalls).toHaveLength(3)
    expect(store.guidedStep).toBe(2)

    // Switch to Expert Mode and verify all 9 roles + reasoning effort selector exist there too
    store.mode = 'expert'
    await flushUi()
    const expertRoleSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Manually select role"]')
    expect(expertRoleSelect).not.toBeNull()
    expect(expertRoleSelect!.options.length).toBe(10)
    expect(host.querySelector('select[aria-label="Planner reasoning effort"]')).not.toBeNull()

    app.unmount()
  })
})
