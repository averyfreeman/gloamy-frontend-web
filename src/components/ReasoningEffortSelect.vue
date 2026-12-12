<script setup lang="ts">
import { REASONING_EFFORT_OPTIONS, type ReasoningEffortLevel } from '@/lib/reasoning'

const props = withDefaults(defineProps<{
  modelValue: ReasoningEffortLevel | ''
  includeDefault?: boolean
  defaultLabel?: string
  disabled?: boolean
  compact?: boolean
  ariaLabel?: string
}>(), {
  includeDefault: true,
  defaultLabel: 'Effort: Default',
  disabled: false,
  compact: true,
  ariaLabel: 'Reasoning effort',
})

const emit = defineEmits<{
  'update:modelValue': [value: ReasoningEffortLevel | '']
}>()

const options = REASONING_EFFORT_OPTIONS

function onChange(event: Event) {
  const val = (event.target as HTMLSelectElement).value as ReasoningEffortLevel | ''
  emit('update:modelValue', val)
}
</script>

<template>
  <select
    :value="props.modelValue"
    :disabled="props.disabled"
    :aria-label="props.ariaLabel"
    title="Reasoning effort (clamped automatically for models with narrower effort ranges)"
    class="rounded-xl border border-border bg-background font-medium text-foreground outline-none transition-colors focus:border-primary disabled:opacity-50"
    :class="props.compact ? 'h-9 px-2.5 text-xs' : 'w-full px-3 py-2.5 text-sm'"
    @change="onChange"
  >
    <option v-if="props.includeDefault" value="">
      {{ props.defaultLabel }}
    </option>
    <option v-for="opt in options" :key="opt.value" :value="opt.value">
      {{ props.compact ? `Effort: ${opt.label}` : opt.label }}
    </option>
  </select>
</template>
