import { apiFetch } from './api'
import type { ReasoningEffortLevel } from './reasoning'

export type TriageTier = 'auto_run' | 'auto_split' | 'overload_trim_required'
export type AudienceScope = 'internal' | 'external'
export type BucketId =
  | 'strategy-operations'
  | 'finance'
  | 'people-productivity'
  | 'product-delivery'
  | 'engineering-analytics'
  | 'research-industry'
  | 'marketing-sales'
  | 'legal-quality'
  | 'documents-presentation'

export interface AttachedSkillRef {
  id: string
  name: string
  domain: string
  tokens: number
  has_python_cli: boolean
}

export interface AnnotatedSpan {
  index: number
  start_byte: number
  end_byte: number
  exact_text: string
  bucket: string
  status: 'keep' | 'cut'
  plain_reason: string | null
  bucket_label: string | null
  audience: AudienceScope | null
}

export interface OmissionSpan {
  id: string
  span_index: number
  start_byte: number
  end_byte: number
  exact_text: string
  verbatim_verified: boolean
  bucket: string
  bucket_label: string
  audience: AudienceScope
  auto_role: string
  plain_reason: string
}

export interface ChainStepSpec {
  id: string
  bucket_id: BucketId
  title: string
  short_label: string
  audience: AudienceScope
  auto_role: string
  enabled: boolean
  is_prerequisite: boolean
  source_excerpts: string[]
  compiled_prompt_markdown: string
  attached_skills: AttachedSkillRef[]
  attached_plugins: string[]
  attached_mcp: string[]
  estimated_tokens: number
}

export interface BucketSummary {
  id: BucketId
  label: string
  short_label: string
  audience: AudienceScope
  auto_role: string
}

export interface TriageRequest {
  prompt: string
  role_mode?: string
  preferred_focus?: BucketId | null
  disabled_cut_ids?: string[]
}

export interface TriageResponse {
  schema_version: string
  tier: TriageTier
  headline: string
  subheadline: string
  role_mode_requested: string
  resolved_role: string
  role_confidence: number
  used_fallback_default: boolean
  audience_clash: boolean
  active_buckets: BucketSummary[]
  active_focus_bucket: BucketId
  estimated_total_tokens: number
  token_cap: number
  overload_reasons: string[]
  spans: AnnotatedSpan[]
  omission_spans: OmissionSpan[]
  trimmed_prompt: string
  suggested_chain: ChainStepSpec[]
  catalog_backed: boolean
}

export interface WorkProductArtifact {
  id: string
  title: string
  path: string | null
  format: string
  audience: AudienceScope
  step_number: number
  preview: string
}

export interface WorkProductAction {
  step_number: number
  kind: string
  summary: string
  status: string
}

export interface WorkProductSchedule {
  id: string
  label: string
  schedule: string
  source_step: number
}

export interface ObservedStepEvent {
  step_id: string
  step_number: number
  title: string
  audience: AudienceScope
  role: string
  status: 'done' | 'paused' | 'skipped' | 'error'
  thread_id?: string | null
  response_markdown: string
  files_touched?: WorkProductArtifact[]
  actions_performed?: WorkProductAction[]
  scheduled_items?: WorkProductSchedule[]
  open_items?: string[]
}

export interface WorkProductManifest {
  schema_version: string
  generated_at: string
  total_steps: number
  completed_steps: number
  artifacts: WorkProductArtifact[]
  changelog: WorkProductAction[]
  scheduled_items: WorkProductSchedule[]
  open_items: string[]
}

export interface ExecutedChainStep {
  stepId: string
  stepNumber: number
  bucketId: BucketId
  title: string
  audience: AudienceScope
  autoRole: string
  status: 'running' | 'paused' | 'done' | 'error'
  threadId?: string | null
  model?: string
  compiledPromptMarkdown: string
  attachedSkills: AttachedSkillRef[]
  attachedPlugins: string[]
  attachedMcp: string[]
  estimatedTokens: number
  carriedContextNote?: string
  responseMarkdown: string
  errorMessage?: string
}

export interface ManualRoleOption {
  id: BucketId
  label: string
}

/**
 * Canonical 9 skill profiles matching `owly-backend/src/skills/domain_profiles.json`
 * and `Settings -> Agent -> Skill profiles` 1:1.
 */
export const MANUAL_ROLE_OPTIONS: ManualRoleOption[] = [
  { id: 'strategy-operations', label: 'Strategy Operations' },
  { id: 'finance', label: 'Finance' },
  { id: 'people-productivity', label: 'People Productivity' },
  { id: 'product-delivery', label: 'Product Delivery' },
  { id: 'engineering-analytics', label: 'Engineering Analytics' },
  { id: 'research-industry', label: 'Research Industry' },
  { id: 'marketing-sales', label: 'Marketing Sales' },
  { id: 'legal-quality', label: 'Legal Quality' },
  { id: 'documents-presentation', label: 'Documents Presentation' },
]

export const LEGACY_ROLE_ALIASES: Record<string, BucketId> = {
  'engineering-lead': 'engineering-analytics',
  engineering_code: 'engineering-analytics',
  'operations-manager': 'strategy-operations',
  business_ops: 'strategy-operations',
  'finance-lead': 'finance',
  financials: 'finance',
  'legal-compliance': 'legal-quality',
  legal_compliance: 'legal-quality',
  'marketing-director': 'marketing-sales',
  marketing_gtm: 'marketing-sales',
}

export const ROLE_LABELS: Record<string, string> = {
  any: 'Auto (Smart Role)',
  ...Object.fromEntries(MANUAL_ROLE_OPTIONS.map(option => [option.id, option.label])),
}

export function normalizeRoleMode(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'any')
    return 'any'
  return LEGACY_ROLE_ALIASES[trimmed] ?? trimmed
}

export function formatRoleLabel(roleId: string): string {
  const normalized = normalizeRoleMode(roleId)
  return ROLE_LABELS[normalized] ?? roleId
}

export async function requestPromptTriage(
  baseUrl: string,
  token: string | null,
  req: TriageRequest,
): Promise<TriageResponse> {
  return apiFetch<TriageResponse>(
    baseUrl,
    '/api/triage',
    {
      method: 'POST',
      body: JSON.stringify({
        prompt: req.prompt,
        role_mode: normalizeRoleMode(req.role_mode ?? 'any'),
        preferred_focus: req.preferred_focus ?? null,
        disabled_cut_ids: req.disabled_cut_ids ?? [],
      }),
    },
    token,
  )
}

export async function requestWorkProduct(
  baseUrl: string,
  token: string | null,
  steps: ObservedStepEvent[],
): Promise<WorkProductManifest> {
  return apiFetch<WorkProductManifest>(
    baseUrl,
    '/api/work-product',
    {
      method: 'POST',
      body: JSON.stringify({ steps }),
    },
    token,
  )
}

export interface ChatExecutionResult {
  response: string
  model: string
  thread_id: string
  reasoning_effort?: ReasoningEffortLevel
}

export async function executePlannerStepChat(
  baseUrl: string,
  token: string | null,
  message: string,
  sessionId?: string | null,
  reasoningEffort?: ReasoningEffortLevel | '' | null,
): Promise<ChatExecutionResult> {
  return apiFetch<ChatExecutionResult>(
    baseUrl,
    '/api/chat',
    {
      method: 'POST',
      body: JSON.stringify({
        message,
        ...(sessionId ? { session_id: sessionId } : {}),
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      }),
    },
    token,
  )
}
