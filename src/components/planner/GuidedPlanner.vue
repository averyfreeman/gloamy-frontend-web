<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import ReasoningEffortSelect from '@/components/ReasoningEffortSelect.vue'
import type { ReasoningEffortLevel } from '@/lib/reasoning'
import WorkProductResults from './WorkProductResults.vue'
import {
  formatRoleLabel,
  MANUAL_ROLE_OPTIONS,
  type BucketId,
  type ChainStepSpec,
  type ExecutedChainStep,
  type TriageResponse,
  type WorkProductManifest,
} from '@/lib/triage'
import type { GuidedStep } from '@/stores/planner'

const props = defineProps<{
  rawPrompt: string
  roleMode: string
  reasoningEffort: ReasoningEffortLevel | ''
  step: GuidedStep
  triageRevision: number
  triage: TriageResponse | null
  isTriaging: boolean
  triageError: string | null
  chainSteps: ChainStepSpec[]
  executedSteps: ExecutedChainStep[]
  isRunningChain: boolean
  workProduct: WorkProductManifest | null
}>()

const emit = defineEmits<{
  'update:rawPrompt': [val: string]
  'update:roleMode': [role: string]
  'update:reasoningEffort': [effort: ReasoningEffortLevel | '']
  'update:step': [step: GuidedStep]
  analyzePrompt: []
  editManually: []
  rerunWithRole: [role: string]
  setFocus: [bucketId: BucketId]
  toggleCut: [cutId: string]
  moveStep: [fromIdx: number, toIdx: number]
  toggleStep: [stepId: string]
  resetOrder: []
  trimAndRunFirst: []
  runChainInOrder: []
  continueAfterError: []
  openResults: []
  resetAll: []
}>()

const expandedStepIds = ref<string[]>([])
const expandedResultIds = ref<string[]>([])
const dragFromIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)

function setStep(next: GuidedStep) {
  emit('update:step', next)
}

watch(() => props.triageRevision, () => {
  const next = props.triage
  if (!next)
    return
  if (props.step === 1) {
    if (next.tier === 'auto_run') {
      setStep(3)
      emit('trimAndRunFirst')
    }
    else {
      setStep(2)
    }
  }
})

watch(() => props.executedSteps.length, (len) => {
  if (len > 0 && props.step < 3) {
    setStep(3)
  }
})

watch(() => props.workProduct, (manifest) => {
  if (manifest && props.step === 3 && !props.isRunningChain) {
    // Results are ready; user can click "See Results →"
  }
})

const enabledSteps = computed(() => props.chainSteps.filter(s => s.enabled))
const allStepsFinished = computed(
  () => props.executedSteps.length > 0 && !props.isRunningChain,
)
const hasPausedOrErroredStep = computed(
  () => props.executedSteps.some(s => s.status === 'error' || s.status === 'paused'),
)

const orderingWarning = computed(() => {
  const enabled = enabledSteps.value
  const prereqIdx = enabled.findIndex(s => s.is_prerequisite)
  const externalIdx = enabled.findIndex(s => s.audience === 'external')
  if (prereqIdx > 0 && externalIdx >= 0 && externalIdx < prereqIdx) {
    return 'Tip: Running Codebase & Docs before External Marketing gives marketing steps fresher product details.'
  }
  return null
})

function toggleStepPreview(id: string) {
  expandedStepIds.value = expandedStepIds.value.includes(id)
    ? expandedStepIds.value.filter(x => x !== id)
    : [...expandedStepIds.value, id]
}

function toggleResultPrompt(id: string) {
  expandedResultIds.value = expandedResultIds.value.includes(id)
    ? expandedResultIds.value.filter(x => x !== id)
    : [...expandedResultIds.value, id]
}

function handleSeeResults() {
  emit('openResults')
  setStep(4)
}

function handleStartNew() {
  emit('resetAll')
  setStep(1)
}

function handleEditManually() {
  emit('editManually')
  setStep(1)
}

function handleManualRoleSelect(event: Event, rerunImmediately: boolean) {
  const value = (event.target as HTMLSelectElement).value || 'any'
  if (rerunImmediately) {
    emit('rerunWithRole', value)
  }
  else {
    emit('update:roleMode', value)
  }
}

function onDragStart(idx: number, e: DragEvent) {
  dragFromIndex.value = idx
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(idx))
  }
}

function onDrop(targetIdx: number) {
  if (dragFromIndex.value !== null && dragFromIndex.value !== targetIdx) {
    emit('moveStep', dragFromIndex.value, targetIdx)
  }
  dragFromIndex.value = null
  dragOverIndex.value = null
}

function onDragEnd() {
  dragFromIndex.value = null
  dragOverIndex.value = null
}
</script>

<template>
  <div class="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8 space-y-5">
    <!-- 4-Step Progress Bar -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="item in [
            { n: 1 as const, label: 'Describe Goal', enabled: true },
            { n: 2 as const, label: 'Plan & Order', enabled: Boolean(triage) },
            { n: 3 as const, label: 'Action Room', enabled: executedSteps.length > 0 },
            { n: 4 as const, label: 'Results', enabled: Boolean(workProduct) },
          ]"
          :key="item.n"
          type="button"
          :disabled="!item.enabled"
          class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors disabled:opacity-40"
          :class="step === item.n
            ? 'bg-primary text-primary-foreground'
            : step > item.n
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-muted text-muted-foreground hover:text-foreground'"
          @click="setStep(item.n)"
        >
          <span>{{ step > item.n ? '✓' : item.n }}</span>
          <span>{{ item.label }}</span>
        </button>
      </div>

      <button
        v-if="step > 1"
        type="button"
        class="text-xs text-muted-foreground hover:text-foreground underline"
        @click="handleStartNew"
      >
        Start new request
      </button>
    </div>

    <!-- Error Banner -->
    <div
      v-if="triageError"
      class="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
    >
      {{ triageError }}
    </div>

    <!-- STEP 1: DESCRIBE GOAL -->
    <div v-if="step === 1" class="rounded-3xl border border-border bg-card p-6 sm:p-8 space-y-5 shadow-sm">
      <div class="space-y-1.5">
        <h1 class="text-xl font-semibold tracking-tight">What would you like to accomplish today?</h1>
        <p class="text-sm text-muted-foreground leading-relaxed">
          Describe your goals, constraints, or deliverables in your own words. For multi-part requests, Owly automatically separates and sequences the work into focused steps.
        </p>
      </div>

      <textarea
        :value="rawPrompt"
        rows="6"
        placeholder="Describe your project, goals, constraints, or deliverables..."
        class="w-full rounded-2xl border border-border bg-background p-4 text-sm leading-relaxed outline-none focus:border-primary"
        @input="emit('update:rawPrompt', ($event.target as HTMLTextAreaElement).value)"
      />

      <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div class="flex flex-wrap items-center gap-2">
          <select
            :value="roleMode"
            aria-label="Manually select role"
            class="h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground outline-none focus:border-primary"
            @change="handleManualRoleSelect($event, false)"
          >
            <option value="any">Manually select role</option>
            <option v-for="opt in MANUAL_ROLE_OPTIONS" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>

          <ReasoningEffortSelect
            :model-value="reasoningEffort"
            aria-label="Planner reasoning effort"
            @update:model-value="emit('update:reasoningEffort', $event)"
          />
        </div>

        <button
          type="button"
          data-testid="planner-send-prompt"
          class="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"
          :disabled="!rawPrompt.trim() || isTriaging"
          @click="emit('analyzePrompt')"
        >
          <Icon v-if="isTriaging" icon="hugeicons:loading-03" class="size-4 animate-spin" />
          <span>{{ isTriaging ? 'Analyzing request…' : 'Send Prompt →' }}</span>
        </button>
      </div>
    </div>

    <!-- STEP 2: SEPARATE INTO DISCRETE STEPS -->
    <div v-else-if="step === 2 && triage" class="rounded-3xl border border-border bg-card p-6 sm:p-8 space-y-6 shadow-sm">
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
            Separate into discrete steps
          </span>
          <select
            :value="roleMode"
            aria-label="Manually select role"
            class="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground outline-none focus:border-primary"
            @change="handleManualRoleSelect($event, true)"
          >
            <option value="any">Manually select role</option>
            <option v-for="opt in MANUAL_ROLE_OPTIONS" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
        </div>
        <h2 class="text-lg font-semibold leading-snug">{{ triage.headline }}</h2>
        <p class="text-sm text-muted-foreground leading-relaxed">{{ triage.subheadline }}</p>
      </div>

      <!-- Top Primary Controls (Identical Size Edit Manually & Trim & Start #1 + 1-Click Chain) -->
      <div class="space-y-2.5 rounded-2xl border border-border/70 bg-background/60 p-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            class="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
            @click="handleEditManually"
          >
            <span>← Edit Manually</span>
          </button>

          <button
            type="button"
            class="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-40"
            :disabled="!enabledSteps.length"
            @click="emit('trimAndRunFirst')"
          >
            <span>Trim &amp; Start #1 →</span>
          </button>
        </div>

        <button
          v-if="enabledSteps.length >= 2"
          type="button"
          class="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 text-sm font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors"
          @click="emit('runChainInOrder')"
        >
          <Icon icon="hugeicons:play-list" class="size-4" />
          <span>Run All {{ enabledSteps.length }} Steps in Order (Single Click) →</span>
        </button>
      </div>

      <!-- Reorderable Suggested Chain -->
      <div class="space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Chained Execution Order (Drag or Use Arrows to Reorder)
          </h3>
          <button
            type="button"
            class="text-xs text-muted-foreground hover:text-foreground underline"
            @click="emit('resetOrder')"
          >
            Reset suggested order
          </button>
        </div>

        <div
          v-if="orderingWarning"
          class="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <Icon icon="hugeicons:information-circle" class="mt-0.5 size-4 shrink-0" />
          <span>{{ orderingWarning }}</span>
        </div>

        <div class="space-y-2">
          <div
            v-for="(chStep, idx) in chainSteps"
            :key="chStep.id"
            draggable="true"
            class="rounded-2xl border bg-background transition-all"
            :class="[
              chStep.enabled ? 'border-border' : 'border-border/40 opacity-55',
              dragOverIndex === idx ? 'ring-2 ring-primary/60' : '',
            ]"
            @dragstart="onDragStart(idx, $event)"
            @dragover.prevent="dragOverIndex = idx"
            @drop.prevent="onDrop(idx)"
            @dragend="onDragEnd"
          >
            <div class="flex items-start gap-3 p-3.5">
              <div class="flex items-center gap-2 pt-0.5">
                <span class="cursor-grab text-muted-foreground/60 hover:text-foreground" title="Drag to reorder">
                  <Icon icon="hugeicons:drag-drop-vertical" class="size-4" />
                </span>
                <input
                  type="checkbox"
                  class="size-4 cursor-pointer"
                  :checked="chStep.enabled"
                  @change="emit('toggleStep', chStep.id)"
                >
              </div>

              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">
                    Step {{ idx + 1 }}
                  </span>
                  <span class="text-sm font-semibold">{{ chStep.title }}</span>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    :class="chStep.audience === 'external'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-blue-500/10 text-blue-700 dark:text-blue-300'"
                  >
                    {{ chStep.audience === 'external' ? 'Customer-Facing' : 'Internal Only' }}
                  </span>
                  <span class="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    {{ formatRoleLabel(chStep.auto_role) }}
                  </span>
                </div>

                <p class="text-xs text-muted-foreground line-clamp-2">
                  {{ chStep.source_excerpts.join(' ') }}
                </p>

                <button
                  type="button"
                  class="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  @click="toggleStepPreview(chStep.id)"
                >
                  <Icon
                    :icon="expandedStepIds.includes(chStep.id) ? 'hugeicons:arrow-down-01' : 'hugeicons:arrow-right-01'"
                    class="size-3.5"
                  />
                  <span>
                    {{ expandedStepIds.includes(chStep.id) ? 'Hide' : 'Preview' }}
                    exact prompt &amp; attached abilities ({{ chStep.attached_skills.length + chStep.attached_plugins.length + chStep.attached_mcp.length }})
                  </span>
                </button>
              </div>

              <div class="flex flex-col gap-1 shrink-0">
                <button
                  type="button"
                  class="flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                  :disabled="idx === 0"
                  title="Move up"
                  @click="emit('moveStep', idx, idx - 1)"
                >
                  <Icon icon="hugeicons:arrow-up-01" class="size-3.5" />
                </button>
                <button
                  type="button"
                  class="flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                  :disabled="idx === chainSteps.length - 1"
                  title="Move down"
                  @click="emit('moveStep', idx, idx + 1)"
                >
                  <Icon icon="hugeicons:arrow-down-01" class="size-3.5" />
                </button>
              </div>
            </div>

            <div
              v-if="expandedStepIds.includes(chStep.id)"
              class="border-t border-border/70 bg-muted/25 p-4 space-y-3"
            >
              <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span class="font-semibold text-muted-foreground">Attached:</span>
                <span
                  v-for="sk in chStep.attached_skills"
                  :key="sk.id"
                  class="rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 font-mono text-blue-700 dark:text-blue-300"
                >
                  +{{ sk.id }} ({{ sk.tokens }}t)
                </span>
                <span
                  v-for="pl in chStep.attached_plugins"
                  :key="pl"
                  class="rounded-md border border-purple-500/25 bg-purple-500/10 px-2 py-0.5 font-mono text-purple-700 dark:text-purple-300"
                >
                  {{ pl }}
                </span>
                <span
                  v-for="mcp in chStep.attached_mcp"
                  :key="mcp"
                  class="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-700 dark:text-emerald-300"
                >
                  MCP:{{ mcp }}
                </span>
              </div>
              <pre class="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-3 font-mono text-[11px] leading-relaxed text-foreground">{{ chStep.compiled_prompt_markdown }}</pre>
            </div>
          </div>
        </div>
      </div>

      <!-- Verbatim Partial-Omission Preview -->
      <div
        v-if="triage.tier === 'overload_trim_required'"
        class="rounded-2xl border border-border bg-background p-5 space-y-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-semibold">
            Exact text separated from Step #1 (click any red part to include it back):
          </span>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="b in triage.active_buckets"
              :key="b.id"
              type="button"
              class="rounded-full border px-2.5 py-0.5 text-[11px]"
              :class="triage.active_focus_bucket === b.id
                ? 'border-primary bg-primary text-primary-foreground font-semibold'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'"
              @click="emit('setFocus', b.id)"
            >
              {{ b.short_label }}
            </button>
          </div>
        </div>
        <p class="text-sm leading-7">
          <template v-for="sp in triage.spans" :key="sp.index">
            <button
              v-if="sp.status === 'cut'"
              type="button"
              class="inline rounded bg-rose-500/15 px-1 py-0.5 text-left text-rose-700 dark:text-rose-300 line-through decoration-rose-500 decoration-2 hover:bg-rose-500/25"
              :title="sp.plain_reason ?? ''"
              @click="emit('toggleCut', `cut-${sp.index}`)"
            >
              {{ sp.exact_text }}
            </button>
            <span v-else class="rounded bg-emerald-500/10 px-0.5 text-foreground">
              {{ sp.exact_text }}
            </span>
            <span>{{ ' ' }}</span>
          </template>
        </p>
      </div>
    </div>

    <!-- STEP 3: LIVE ACTION ROOM -->
    <div v-else-if="step === 3" class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <div class="flex items-center gap-2.5">
          <Icon
            :icon="isRunningChain ? 'hugeicons:loading-03' : 'hugeicons:checkmark-badge-01'"
            class="size-5"
            :class="isRunningChain ? 'animate-spin text-primary' : 'text-emerald-500'"
          />
          <div>
            <div class="text-sm font-semibold">
              {{ isRunningChain
                ? 'Running steps in order…'
                : `Finished ${executedSteps.filter(s => s.status === 'done').length} of ${executedSteps.length} step${executedSteps.length === 1 ? '' : 's'}` }}
            </div>
            <div class="text-[11px] text-muted-foreground">
              Live progress view — inspect results and changelog when ready.
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            v-if="hasPausedOrErroredStep"
            type="button"
            class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200"
            @click="emit('continueAfterError')"
          >
            Continue Remaining Chain →
          </button>
          <button
            v-if="allStepsFinished"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
            @click="handleSeeResults"
          >
            <span>See Results →</span>
          </button>
        </div>
      </div>

      <div
        v-for="res in executedSteps"
        :key="res.stepId"
        class="rounded-3xl border bg-card p-5 space-y-3 shadow-sm"
        :class="res.status === 'error' ? 'border-rose-500/40' : 'border-border'"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
              :class="res.status === 'done'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : res.status === 'error'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'bg-primary/15 text-primary'"
            >
              {{ res.status === 'done' ? '✓' : res.stepNumber }}
            </span>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="text-sm font-semibold">Step {{ res.stepNumber }}: {{ res.title }}</h3>
                <span class="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                  {{ formatRoleLabel(res.autoRole) }} · {{ res.audience === 'external' ? 'Customer-Facing' : 'Internal Only' }}
                </span>
              </div>
              <p v-if="res.carriedContextNote" class="text-[11px] text-muted-foreground mt-0.5">
                {{ res.carriedContextNote }}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
              @click="toggleResultPrompt(res.stepId)"
            >
              <Icon
                :icon="expandedResultIds.includes(res.stepId) ? 'hugeicons:arrow-down-01' : 'hugeicons:arrow-right-01'"
                class="size-3.5"
              />
              <span>View sent prompt &amp; abilities</span>
            </button>

            <select
              :value="roleMode"
              aria-label="Manually select role"
              class="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground outline-none focus:border-primary"
              @change="handleManualRoleSelect($event, true)"
            >
              <option value="any">Manually select role</option>
              <option v-for="opt in MANUAL_ROLE_OPTIONS" :key="opt.id" :value="opt.id">
                {{ opt.label }}
              </option>
            </select>
          </div>
        </div>

        <div
          v-if="expandedResultIds.includes(res.stepId)"
          class="rounded-2xl border border-border bg-muted/25 p-3.5 space-y-2"
        >
          <div class="flex flex-wrap gap-1.5 font-mono text-[10px]">
            <span v-for="sk in res.attachedSkills" :key="sk.id" class="rounded bg-blue-500/10 px-1.5 py-0.5 text-blue-700 dark:text-blue-300">+{{ sk.id }}</span>
            <span v-for="pl in res.attachedPlugins" :key="pl" class="rounded bg-purple-500/10 px-1.5 py-0.5 text-purple-700 dark:text-purple-300">{{ pl }}</span>
            <span v-for="mcp in res.attachedMcp" :key="mcp" class="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">MCP:{{ mcp }}</span>
          </div>
          <pre class="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-3 font-mono text-[11px]">{{ res.compiledPromptMarkdown }}</pre>
        </div>

        <div v-if="res.status === 'running'" class="flex items-center gap-2 text-xs text-muted-foreground py-2">
          <Icon icon="hugeicons:loading-03" class="size-4 animate-spin text-primary" />
          <span>Executing via Owly gateway…</span>
        </div>

        <div v-else-if="res.status === 'error'" class="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          {{ res.errorMessage || 'Step execution failed.' }}
        </div>

        <div v-else class="whitespace-pre-line rounded-2xl border border-border/70 bg-background p-4 text-sm leading-relaxed">
          {{ res.responseMarkdown }}
        </div>
      </div>

      <!-- Bottom Prominent "See Results →" Button Once Complete -->
      <div v-if="allStepsFinished" class="flex justify-end pt-2">
        <button
          type="button"
          class="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-90 shadow-sm"
          @click="handleSeeResults"
        >
          <span>See Results →</span>
        </button>
      </div>
    </div>

    <!-- STEP 4: DETERMINISTIC WORK PRODUCT & CHANGELOG -->
    <WorkProductResults
      v-else-if="step === 4 && workProduct"
      :manifest="workProduct"
      @back-to-action="setStep(3)"
      @new-request="handleStartNew"
    />
  </div>
</template>
