<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { Icon } from '@iconify/vue'
import GuidedPlanner from '@/components/planner/GuidedPlanner.vue'
import WorkProductResults from '@/components/planner/WorkProductResults.vue'
import ReasoningEffortSelect from '@/components/ReasoningEffortSelect.vue'
import type { ReasoningEffortLevel } from '@/lib/reasoning'
import { useAuthStore } from '@/stores/auth'
import { usePlannerStore, type GuidedStep } from '@/stores/planner'
import {
  executePlannerStepChat,
  formatRoleLabel,
  MANUAL_ROLE_OPTIONS,
  requestPromptTriage,
  requestWorkProduct,
  ROLE_LABELS,
  type BucketId,
  type ChainStepSpec,
  type ExecutedChainStep,
  type ObservedStepEvent,
} from '@/lib/triage'

const auth = useAuthStore()
const plannerStore = usePlannerStore()

const {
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
} = storeToRefs(plannerStore)

const debugJson = computed(() => (triage.value ? JSON.stringify(triage.value, null, 2) : '{}'))

async function runTriage() {
  if (!rawPrompt.value.trim()) return
  plannerStore.prepareForFreshTriage()
  isTriaging.value = true
  try {
    const res = await requestPromptTriage(auth.baseUrl, auth.token, {
      prompt: rawPrompt.value,
      role_mode: roleMode.value,
      preferred_focus: preferredFocus.value,
      disabled_cut_ids: disabledCutIds.value,
    })
    triage.value = res
    chainSteps.value = res.suggested_chain.map(s => ({ ...s }))
    triageRevision.value += 1
  }
  catch (err) {
    triageError.value = err instanceof Error ? err.message : 'Unable to analyze prompt.'
  }
  finally {
    isTriaging.value = false
  }
}

function handleUpdatePrompt(val: string) {
  plannerStore.updatePrompt(val)
}

function handleUpdateRoleMode(nextRole: string) {
  plannerStore.setRoleMode(nextRole)
}

function handleUpdateReasoningEffort(nextEffort: ReasoningEffortLevel | '') {
  plannerStore.setReasoningEffort(nextEffort)
}

function handleUpdateStep(nextStep: GuidedStep) {
  guidedStep.value = nextStep
}

function handleEditManually() {
  plannerStore.returnToManualEdit()
}

async function handleRerunWithRole(nextRole: string) {
  plannerStore.setRoleMode(nextRole)
  if (!rawPrompt.value.trim())
    return
  await runTriage()
  if (triage.value && chainSteps.value.length > 0) {
    if (nextRole !== 'any' || triage.value.tier === 'auto_run') {
      guidedStep.value = 3
      await handleTrimAndRunFirst()
    }
    else {
      guidedStep.value = 2
    }
  }
}

async function handleSetFocus(bucketId: BucketId) {
  preferredFocus.value = bucketId
  disabledCutIds.value = []
  await runTriage()
  const idx = chainSteps.value.findIndex(s => s.bucket_id === bucketId)
  if (idx > 0) handleMoveStep(idx, 0)
}

async function handleToggleCut(cutId: string) {
  disabledCutIds.value = disabledCutIds.value.includes(cutId)
    ? disabledCutIds.value.filter(x => x !== cutId)
    : [...disabledCutIds.value, cutId]
  await runTriage()
}

function handleMoveStep(fromIdx: number, toIdx: number) {
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= chainSteps.value.length || toIdx >= chainSteps.value.length) return
  const next = [...chainSteps.value]
  const [moved] = next.splice(fromIdx, 1)
  if (!moved) return
  next.splice(toIdx, 0, moved)
  chainSteps.value = next
}

function handleToggleStep(stepId: string) {
  chainSteps.value = chainSteps.value.map(s => (s.id === stepId ? { ...s, enabled: !s.enabled } : s))
}

function handleResetOrder() {
  if (!triage.value) return
  chainSteps.value = triage.value.suggested_chain.map(s => ({ ...s }))
}

async function compileWorkProductFromObserved() {
  const observed: ObservedStepEvent[] = executedSteps.value.map(st => ({
    step_id: st.stepId,
    step_number: st.stepNumber,
    title: st.title,
    audience: st.audience,
    role: st.autoRole,
    status: st.status === 'running' ? 'paused' : st.status,
    thread_id: st.threadId ?? null,
    response_markdown: st.responseMarkdown,
    open_items: st.errorMessage ? [st.errorMessage] : [],
  }))
  try {
    workProduct.value = await requestWorkProduct(auth.baseUrl, auth.token, observed)
  }
  catch {
    // Graceful local assembly if daemon is temporarily unreachable after step completion
    workProduct.value = {
      schema_version: 'owly.work_product.v1',
      generated_at: new Date().toISOString(),
      total_steps: observed.length,
      completed_steps: observed.filter(o => o.status === 'done').length,
      artifacts: observed
        .filter(o => o.response_markdown.trim().length > 0)
        .map(o => ({
          id: `artifact-step-${o.step_number}`,
          title: o.title,
          path: o.thread_id ? `thread://${o.thread_id}` : null,
          format: 'markdown',
          audience: o.audience,
          step_number: o.step_number,
          preview: o.response_markdown,
        })),
      changelog: observed.map(o => ({
        step_number: o.step_number,
        kind: 'llm_step',
        summary: `Completed "${o.title}" (${formatRoleLabel(o.role)})`,
        status: o.status === 'done' ? 'pass' : 'fix',
      })),
      scheduled_items: [],
      open_items: observed.flatMap(o => o.open_items ?? []),
    }
  }
}

async function runStepsSequentially(stepsToRun: ChainStepSpec[]) {
  if (!stepsToRun.length) return
  isRunningChain.value = true
  workProduct.value = null
  expertShowResults.value = false
  remainingQueue.value = [...stepsToRun]

  while (remainingQueue.value.length > 0) {
    const nextStep = remainingQueue.value.shift()!
    const stepNumber = executedSteps.value.length + 1

    // Carry forward compact summary from preceding compatible step (never leak confidential internal financials into external copy)
    const prevDone = [...executedSteps.value]
      .reverse()
      .find(s => s.status === 'done' && (nextStep.audience === 'internal' || s.bucketId === 'engineering-analytics'))

    const carriedContextBlock = prevDone
      ? `\n\n## Prior Step Context (${prevDone.title})\n${prevDone.responseMarkdown.slice(0, 1200)}`
      : ''

    const finalPrompt = `${nextStep.compiled_prompt_markdown}${carriedContextBlock}`

    const entry: ExecutedChainStep = {
      stepId: nextStep.id,
      stepNumber,
      bucketId: nextStep.bucket_id,
      title: nextStep.title,
      audience: nextStep.audience,
      autoRole: nextStep.auto_role,
      status: 'running',
      compiledPromptMarkdown: finalPrompt,
      attachedSkills: nextStep.attached_skills,
      attachedPlugins: nextStep.attached_plugins,
      attachedMcp: nextStep.attached_mcp,
      estimatedTokens: nextStep.estimated_tokens,
      carriedContextNote: prevDone ? `Carried forward approved context from Step ${prevDone.stepNumber}: ${prevDone.title}` : undefined,
      responseMarkdown: '',
    }
    executedSteps.value = [...executedSteps.value, entry]

    try {
      const chatRes = await executePlannerStepChat(
        auth.baseUrl,
        auth.token,
        finalPrompt,
        null,
        reasoningEffort.value || null,
      )
      executedSteps.value = executedSteps.value.map(item =>
        item.stepId === nextStep.id
          ? {
              ...item,
              status: 'done',
              threadId: chatRes.thread_id,
              model: chatRes.model,
              responseMarkdown: chatRes.response,
            }
          : item,
      )
    }
    catch (err) {
      const msg = err instanceof Error ? err.message : 'Step execution failed.'
      executedSteps.value = executedSteps.value.map(item =>
        item.stepId === nextStep.id
          ? { ...item, status: 'error', errorMessage: msg }
          : item,
      )
      // Pause chain cleanly on step failure so user can inspect or continue remaining steps
      isRunningChain.value = false
      await compileWorkProductFromObserved()
      return
    }
  }

  isRunningChain.value = false
  await compileWorkProductFromObserved()
}

async function handleTrimAndRunFirst() {
  const first = chainSteps.value.find(s => s.enabled) ?? chainSteps.value[0]
  if (!first) return
  executedSteps.value = []
  await runStepsSequentially([first])
}

async function handleRunChainInOrder() {
  const enabled = chainSteps.value.filter(s => s.enabled)
  if (!enabled.length) return
  executedSteps.value = []
  await runStepsSequentially(enabled)
}

async function handleContinueAfterError() {
  if (!remainingQueue.value.length) return
  await runStepsSequentially([...remainingQueue.value])
}

function handleResetAll() {
  plannerStore.resetAll()
}

function toggleExpertPrompt(id: string) {
  expandedExpertPromptIds.value = expandedExpertPromptIds.value.includes(id)
    ? expandedExpertPromptIds.value.filter(x => x !== id)
    : [...expandedExpertPromptIds.value, id]
}
</script>

<template>
  <div class="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-background text-foreground">
    <!-- Top Mode Bar: Guided Mode (Default) vs Expert Mode + Dev Inspector -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card/40 px-4 py-2 text-xs">
      <div class="flex items-center gap-2.5">
        <div class="inline-flex rounded-lg border border-border bg-background p-0.5 text-[11px]">
          <button
            type="button"
            class="rounded-md px-2.5 py-1 font-medium transition-colors"
            :class="mode === 'guided' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
            @click="mode = 'guided'"
          >
            Guided Mode
          </button>
          <button
            type="button"
            class="rounded-md px-2.5 py-1 font-medium transition-colors"
            :class="mode === 'expert' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
            @click="mode = 'expert'"
          >
            Expert Mode
          </button>
        </div>
        <span class="hidden sm:inline text-[11px] text-muted-foreground">
          Automatic role routing &amp; discrete step chaining
        </span>
      </div>

      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] transition-colors"
        :class="devInspectorOpen
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-background text-muted-foreground hover:text-foreground'"
        @click="devInspectorOpen = !devInspectorOpen"
      >
        <Icon icon="hugeicons:code-square" class="size-3.5" />
        <span>Dev Inspector</span>
      </button>
    </div>

    <!-- Main Body + Optional Dev Inspector -->
    <div class="relative flex min-h-0 flex-1 overflow-hidden">
      <div class="min-w-0 flex-1 overflow-y-auto">
        <!-- GUIDED MODE (PRIMARY) -->
        <GuidedPlanner
          v-if="mode === 'guided'"
          :raw-prompt="rawPrompt"
          :role-mode="roleMode"
          :reasoning-effort="reasoningEffort"
          :step="guidedStep"
          :triage-revision="triageRevision"
          :triage="triage"
          :is-triaging="isTriaging"
          :triage-error="triageError"
          :chain-steps="chainSteps"
          :executed-steps="executedSteps"
          :is-running-chain="isRunningChain"
          :work-product="workProduct"
          @update:raw-prompt="handleUpdatePrompt"
          @update:role-mode="handleUpdateRoleMode"
          @update:reasoning-effort="handleUpdateReasoningEffort"
          @update:step="handleUpdateStep"
          @analyze-prompt="runTriage"
          @edit-manually="handleEditManually"
          @rerun-with-role="handleRerunWithRole"
          @set-focus="handleSetFocus"
          @toggle-cut="handleToggleCut"
          @move-step="handleMoveStep"
          @toggle-step="handleToggleStep"
          @reset-order="handleResetOrder"
          @trim-and-run-first="handleTrimAndRunFirst"
          @run-chain-in-order="handleRunChainInOrder"
          @continue-after-error="handleContinueAfterError"
          @open-results="compileWorkProductFromObserved"
          @reset-all="handleResetAll"
        />

        <!-- EXPERT MODE (CHAT CANVAS + INLINE CHAIN + RESULTS) -->
        <div v-else class="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
          <WorkProductResults
            v-if="expertShowResults && workProduct"
            :manifest="workProduct"
            @back-to-action="expertShowResults = false"
            @new-request="handleResetAll"
          />

          <template v-else>
            <div class="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-sm">
              <textarea
                :value="rawPrompt"
                rows="4"
                placeholder="Describe your project, goals, constraints, or deliverables..."
                class="w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
                @input="handleUpdatePrompt(($event.target as HTMLTextAreaElement).value)"
              />
              <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                <div class="flex flex-wrap items-center gap-2">
                  <select
                    :value="roleMode"
                    aria-label="Manually select role"
                    class="h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground outline-none focus:border-primary"
                    @change="handleUpdateRoleMode(($event.target as HTMLSelectElement).value)"
                  >
                    <option value="any">Manually select role</option>
                    <option v-for="opt in MANUAL_ROLE_OPTIONS" :key="opt.id" :value="opt.id">
                      {{ opt.label }}
                    </option>
                  </select>

                  <ReasoningEffortSelect
                    :model-value="reasoningEffort"
                    aria-label="Planner reasoning effort"
                    @update:model-value="handleUpdateReasoningEffort"
                  />
                </div>
                <button
                  type="button"
                  data-testid="expert-send-prompt"
                  class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"
                  :disabled="!rawPrompt.trim() || isTriaging"
                  @click="runTriage"
                >
                  <Icon v-if="isTriaging" icon="hugeicons:loading-03" class="size-3.5 animate-spin" />
                  <span>{{ isTriaging ? 'Analyzing…' : 'Send Prompt' }}</span>
                </button>
              </div>
            </div>

            <div
              v-if="triage && !executedSteps.length"
              class="rounded-2xl border border-amber-500/40 bg-card p-5 space-y-4 shadow-sm"
            >
              <div class="space-y-1">
                <span class="inline-flex rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Separate into discrete steps
                </span>
                <h2 class="text-base font-semibold">{{ triage.headline }}</h2>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  class="flex h-10 w-full items-center justify-center rounded-xl border border-border bg-background text-xs font-semibold hover:bg-muted"
                  @click="handleResetAll"
                >
                  ← Edit Manually
                </button>
                <button
                  type="button"
                  class="flex h-10 w-full items-center justify-center rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:opacity-90"
                  @click="handleTrimAndRunFirst"
                >
                  Trim &amp; Start #1 →
                </button>
              </div>

              <button
                v-if="chainSteps.filter(s => s.enabled).length >= 2"
                type="button"
                class="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                @click="handleRunChainInOrder"
              >
                <span>Run All {{ chainSteps.filter(s => s.enabled).length }} Steps in Order →</span>
              </button>

              <div class="space-y-2">
                <div
                  v-for="(st, idx) in chainSteps"
                  :key="st.id"
                  class="rounded-xl border border-border bg-background/70 p-3 space-y-1.5 text-xs"
                >
                  <div class="flex items-center justify-between gap-2">
                    <label class="flex items-center gap-2 font-semibold cursor-pointer">
                      <input type="checkbox" class="size-4 cursor-pointer" :checked="st.enabled" @change="handleToggleStep(st.id)">
                      <span>#{{ idx + 1 }} {{ st.title }}</span>
                      <span class="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">{{ formatRoleLabel(st.auto_role) }}</span>
                    </label>
                    <div class="flex gap-1">
                      <button type="button" class="rounded border border-border px-1.5 py-0.5 text-[10px]" :disabled="idx === 0" @click="handleMoveStep(idx, idx - 1)">↑</button>
                      <button type="button" class="rounded border border-border px-1.5 py-0.5 text-[10px]" :disabled="idx === chainSteps.length - 1" @click="handleMoveStep(idx, idx + 1)">↓</button>
                    </div>
                  </div>
                  <button type="button" class="text-[11px] text-primary hover:underline" @click="toggleExpertPrompt(st.id)">
                    {{ expandedExpertPromptIds.includes(st.id) ? '▾ Hide' : '▸ Preview' }} exact prompt &amp; abilities
                  </button>
                  <pre v-if="expandedExpertPromptIds.includes(st.id)" class="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-2.5 font-mono text-[11px]">{{ st.compiled_prompt_markdown }}</pre>
                </div>
              </div>
            </div>

            <div
              v-for="res in executedSteps"
              :key="res.stepId"
              class="rounded-2xl border border-border bg-card p-5 space-y-3"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold">Step {{ res.stepNumber }}: {{ res.title }}</span>
                <div class="flex flex-wrap items-center gap-2">
                  <button type="button" class="text-[11px] text-muted-foreground underline" @click="toggleExpertPrompt(`res-${res.stepId}`)">
                    {{ expandedExpertPromptIds.includes(`res-${res.stepId}`) ? 'Hide' : 'View' }} sent prompt &amp; abilities
                  </button>
                  <select
                    :value="roleMode"
                    aria-label="Manually select role"
                    class="rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground outline-none focus:border-primary"
                    @change="handleRerunWithRole(($event.target as HTMLSelectElement).value)"
                  >
                    <option value="any">Manually select role</option>
                    <option v-for="opt in MANUAL_ROLE_OPTIONS" :key="opt.id" :value="opt.id">
                      {{ opt.label }}
                    </option>
                  </select>
                </div>
              </div>
              <pre v-if="expandedExpertPromptIds.includes(`res-${res.stepId}`)" class="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-2.5 font-mono text-[11px]">{{ res.compiledPromptMarkdown }}</pre>
              <div v-if="res.status === 'running'" class="text-xs text-muted-foreground">Running…</div>
              <div v-else-if="res.status === 'error'" class="text-xs text-rose-500">{{ res.errorMessage }}</div>
              <div v-else class="whitespace-pre-line text-sm leading-relaxed">{{ res.responseMarkdown }}</div>
            </div>

            <div v-if="workProduct && !isRunningChain" class="flex justify-end">
              <button
                type="button"
                class="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                @click="expertShowResults = true"
              >
                <span>See Results →</span>
              </button>
            </div>
          </template>
        </div>
      </div>

      <!-- Collapsible Developer Inspector -->
      <aside
        v-if="devInspectorOpen"
        class="w-full max-w-[400px] shrink-0 border-l border-border bg-card flex flex-col h-full shadow-xl"
      >
        <div class="flex items-center justify-between border-b border-border px-4 py-2.5">
          <span class="font-mono text-xs font-bold uppercase text-primary">Developer Inspector</span>
          <button type="button" class="text-muted-foreground hover:text-foreground" @click="devInspectorOpen = false">
            <Icon icon="hugeicons:cancel-01" class="size-4" />
          </button>
        </div>
        <div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div class="space-y-1">
            <label class="block font-mono text-[11px] text-muted-foreground">Role Mode (Default: any)</label>
            <select
              v-model="roleMode"
              class="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs outline-none"
              @change="rawPrompt.trim() && handleRerunWithRole(roleMode)"
            >
              <option v-for="(label, id) in ROLE_LABELS" :key="id" :value="id">{{ label }}</option>
            </select>
          </div>

          <div v-if="triage" class="rounded-xl border border-border bg-background p-3 font-mono text-[11px] space-y-1">
            <div>tier: <strong>{{ triage.tier }}</strong></div>
            <div>resolved_role: <strong>{{ triage.resolved_role }}</strong> (conf {{ triage.role_confidence }})</div>
            <div>catalog_backed: <strong>{{ triage.catalog_backed }}</strong></div>
            <div>est_tokens: <strong>{{ triage.estimated_total_tokens }}</strong> / {{ triage.token_cap }}</div>
          </div>

          <div class="space-y-1">
            <div class="font-mono text-[11px] text-muted-foreground">owly.handoff.batch.v1 Response:</div>
            <pre class="overflow-x-auto rounded-xl bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">{{ debugJson }}</pre>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
