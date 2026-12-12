import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { ReasoningEffortLevel } from '@/lib/reasoning'
import {
  normalizeRoleMode,
  type BucketId,
  type ChainStepSpec,
  type ExecutedChainStep,
  type TriageResponse,
  type WorkProductManifest,
} from '@/lib/triage'

const PLANNER_STORAGE_KEY = 'owly.planner.state.v1'

export type PlannerMode = 'guided' | 'expert'
export type GuidedStep = 1 | 2 | 3 | 4

interface PersistedPlannerSnapshot {
  mode: PlannerMode
  devInspectorOpen: boolean
  roleMode: string
  reasoningEffort: ReasoningEffortLevel | ''
  rawPrompt: string
  preferredFocus: BucketId | null
  disabledCutIds: string[]
  guidedStep: GuidedStep
  triage: TriageResponse | null
  chainSteps: ChainStepSpec[]
}

function readPersistedSnapshot(): Partial<PersistedPlannerSnapshot> {
  if (typeof window === 'undefined' || !window.sessionStorage)
    return {}
  try {
    const raw = window.sessionStorage.getItem(PLANNER_STORAGE_KEY)
    if (!raw)
      return {}
    const parsed = JSON.parse(raw) as Partial<PersistedPlannerSnapshot>
    return parsed && typeof parsed === 'object' ? parsed : {}
  }
  catch {
    return {}
  }
}

function normalizeEffort(raw: unknown): ReasoningEffortLevel | '' {
  return raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'xhigh' ? raw : ''
}

export const usePlannerStore = defineStore('planner', () => {
  const initial = readPersistedSnapshot()

  const mode = ref<PlannerMode>(initial.mode === 'expert' ? 'expert' : 'guided')
  const devInspectorOpen = ref<boolean>(Boolean(initial.devInspectorOpen))
  const roleMode = ref<string>(
    typeof initial.roleMode === 'string' && initial.roleMode.trim()
      ? normalizeRoleMode(initial.roleMode)
      : 'any',
  )
  const reasoningEffort = ref<ReasoningEffortLevel | ''>(normalizeEffort(initial.reasoningEffort))
  const rawPrompt = ref<string>(typeof initial.rawPrompt === 'string' ? initial.rawPrompt : '')
  const preferredFocus = ref<BucketId | null>(initial.preferredFocus ?? null)
  const disabledCutIds = ref<string[]>(Array.isArray(initial.disabledCutIds) ? initial.disabledCutIds : [])
  const guidedStep = ref<GuidedStep>(
    initial.guidedStep === 2 || initial.guidedStep === 3 || initial.guidedStep === 4
      ? initial.guidedStep
      : 1,
  )

  const triage = ref<TriageResponse | null>(initial.triage ?? null)
  const isTriaging = ref(false)
  const triageError = ref<string | null>(null)
  const triageRevision = ref(0)

  const chainSteps = ref<ChainStepSpec[]>(Array.isArray(initial.chainSteps) ? initial.chainSteps : [])
  const executedSteps = ref<ExecutedChainStep[]>([])
  const remainingQueue = ref<ChainStepSpec[]>([])
  const isRunningChain = ref(false)
  const workProduct = ref<WorkProductManifest | null>(null)
  const expertShowResults = ref(false)
  const expandedExpertPromptIds = ref<string[]>([])

  // If restored at step 3/4 with no in-memory executedSteps, step back to 2 (if triage exists) or 1
  if (guidedStep.value >= 3 && executedSteps.value.length === 0) {
    guidedStep.value = triage.value ? 2 : 1
  }

  function persistSnapshot() {
    if (typeof window === 'undefined' || !window.sessionStorage)
      return
    try {
      const snapshot: PersistedPlannerSnapshot = {
        mode: mode.value,
        devInspectorOpen: devInspectorOpen.value,
        roleMode: roleMode.value,
        reasoningEffort: reasoningEffort.value,
        rawPrompt: rawPrompt.value,
        preferredFocus: preferredFocus.value,
        disabledCutIds: disabledCutIds.value,
        guidedStep: guidedStep.value,
        triage: triage.value,
        chainSteps: chainSteps.value,
      }
      window.sessionStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(snapshot))
    }
    catch {
      // Ignore storage quota or private mode failures
    }
  }

  watch(
    [mode, devInspectorOpen, roleMode, reasoningEffort, rawPrompt, preferredFocus, disabledCutIds, guidedStep, triage, chainSteps],
    persistSnapshot,
    { deep: true },
  )

  function updatePrompt(val: string) {
    rawPrompt.value = val
    preferredFocus.value = null
    disabledCutIds.value = []
  }

  function setRoleMode(nextRole: string) {
    roleMode.value = normalizeRoleMode(nextRole)
  }

  function setReasoningEffort(nextEffort: ReasoningEffortLevel | '') {
    reasoningEffort.value = nextEffort
  }

  function prepareForFreshTriage() {
    executedSteps.value = []
    remainingQueue.value = []
    isRunningChain.value = false
    workProduct.value = null
    expertShowResults.value = false
    triageError.value = null
  }

  function returnToManualEdit() {
    guidedStep.value = 1
    executedSteps.value = []
    remainingQueue.value = []
    isRunningChain.value = false
    workProduct.value = null
    expertShowResults.value = false
    triageError.value = null
  }

  function resetAll() {
    triage.value = null
    triageError.value = null
    chainSteps.value = []
    executedSteps.value = []
    remainingQueue.value = []
    isRunningChain.value = false
    workProduct.value = null
    expertShowResults.value = false
    preferredFocus.value = null
    disabledCutIds.value = []
    guidedStep.value = 1
  }

  return {
    mode,
    devInspectorOpen,
    roleMode,
    reasoningEffort,
    rawPrompt,
    preferredFocus,
    disabledCutIds,
    guidedStep,
    triage,
    isTriaging,
    triageError,
    triageRevision,
    chainSteps,
    executedSteps,
    remainingQueue,
    isRunningChain,
    workProduct,
    expertShowResults,
    expandedExpertPromptIds,
    updatePrompt,
    setRoleMode,
    setReasoningEffort,
    prepareForFreshTriage,
    returnToManualEdit,
    resetAll,
  }
})
