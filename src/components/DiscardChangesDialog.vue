<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

defineProps<{ description: string }>()

const dialog = ref<HTMLDialogElement>()
let pending: Promise<boolean> | undefined
let resolve: ((discard: boolean) => void) | undefined

function finish(discard: boolean) {
  resolve?.(discard)
  resolve = undefined
  pending = undefined
  if (dialog.value?.open)
    dialog.value.close()
}

function ask(): Promise<boolean> {
  if (pending)
    return pending
  if (!dialog.value)
    return Promise.resolve(false)

  const answer = new Promise<boolean>(complete => resolve = complete)
  pending = answer
  dialog.value.showModal()
  return answer
}

onBeforeUnmount(() => finish(false))
defineExpose({ ask })
</script>

<template>
  <dialog
    ref="dialog"
    aria-label="Discard unsaved changes?"
    class="m-auto w-full max-w-sm rounded-xl border border-border bg-background p-5 text-foreground backdrop:bg-black/50"
    @cancel.prevent="finish(false)"
  >
    <h2 class="text-base font-semibold">Discard unsaved changes?</h2>
    <p class="mt-2 text-sm text-muted-foreground">{{ description }}</p>
    <div class="mt-5 flex justify-end gap-2">
      <button autofocus type="button" class="rounded-lg border px-3 py-2 text-sm" @click="finish(false)">
        Keep editing
      </button>
      <button type="button" class="rounded-lg bg-destructive px-3 py-2 text-sm text-white" @click="finish(true)">
        Discard changes
      </button>
    </div>
  </dialog>
</template>
