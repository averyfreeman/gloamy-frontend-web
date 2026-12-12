<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import ReasoningEffortSelect from '@/components/ReasoningEffortSelect.vue'
import type { ReasoningEffortLevel } from '@/lib/reasoning'

const props = withDefaults(defineProps<{
  disabled?: boolean
  modelValue?: string
  reasoningEffort?: ReasoningEffortLevel | ''
}>(), {
  disabled: false,
  modelValue: undefined,
  reasoningEffort: '',
})

const emit = defineEmits<{
  submit: [text: string]
  'update:modelValue': [value: string]
  'update:reasoningEffort': [value: ReasoningEffortLevel | '']
}>()

const internalMessage = ref('')
const textarea = ref<HTMLTextAreaElement | null>(null)

const message = computed({
  get: () => (props.modelValue !== undefined ? props.modelValue : internalMessage.value),
  set: (value: string) => {
    if (props.modelValue !== undefined) {
      emit('update:modelValue', value)
    } else {
      internalMessage.value = value
    }
  },
})

function adjustHeight() {
  if (!textarea.value) return
  textarea.value.style.height = 'auto'
  textarea.value.style.height = `${textarea.value.scrollHeight}px`
}

watch(message, async () => {
  await nextTick()
  adjustHeight()
})

onMounted(() => {
  adjustHeight()
  if (message.value.trim()) {
    textarea.value?.focus()
  }
})

function submit() {
  if (props.disabled || !message.value.trim()) return
  const payload = message.value.trim()
  emit('submit', payload)
  message.value = ''
  if (textarea.value) textarea.value.style.height = 'auto'
}
</script>

<template>
  <div class="w-full">
    <div class="flex flex-col bg-card border border-border/50 rounded-[20px] overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)] dark:shadow-none transition-all duration-300 focus-within:shadow-[0_4px_24px_rgba(0,0,0,0.06)] dark:focus-within:shadow-none focus-within:border-border">

      <!-- Top Input Area -->
      <div class="px-4 pt-4 pb-3">
        <textarea
          ref="textarea"
          v-model="message"
          rows="1"
          placeholder="Ask owly to complete a task for you"
          class="w-full bg-transparent text-[15px] text-foreground placeholder:text-muted-foreground/60 outline-none resize-none min-h-[44px] max-h-[300px] leading-relaxed transition-[height] duration-200"
          :disabled="props.disabled"
          @keydown.enter.exact.prevent="submit"
        />

        <!-- Action Bar -->
        <div class="flex items-center justify-between gap-2 mt-2">
          <ReasoningEffortSelect
            :model-value="props.reasoningEffort"
            :disabled="props.disabled"
            aria-label="Session reasoning effort"
            @update:model-value="emit('update:reasoningEffort', $event)"
          />
          <button
            class="flex items-center justify-center transition-all duration-300"
            :class="!props.disabled && message.trim() ? 'text-foreground scale-100 hover:opacity-80' : 'text-muted-foreground/40 scale-95 cursor-not-allowed'"
            :disabled="props.disabled || !message.trim()"
            title="Send message"
            @click="submit"
          >
            <Icon icon="hugeicons:sent" class="size-4" />
          </button>
        </div>
      </div>

    </div>
  </div>
</template>
