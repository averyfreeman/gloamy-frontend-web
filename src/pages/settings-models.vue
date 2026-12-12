<script setup lang="ts">
import type { IntegrationCatalogEntry } from '@/components/providers/types'
import { nextTick, onMounted, ref } from 'vue'
import CodexSetupDialog from '@/components/providers/CodexSetupDialog.vue'
import CodexUsagePanel from '@/components/providers/CodexUsagePanel.vue'
import OpenAiApiKeySetupDialog from '@/components/providers/OpenAiApiKeySetupDialog.vue'
import { useAuthStore } from '@/stores/auth'

const providers = [
  { id: 'openai-api', label: 'OpenAI API key', description: 'Use an API key from an OpenAI project.', action: 'Manage API key' },
  { id: 'openai-codex', label: 'ChatGPT sign-in', description: 'Connect your ChatGPT account and select a model.', action: 'Manage sign-in and model' },
] as const

const auth = useAuthStore()
const entries = ref<IntegrationCatalogEntry[]>([])
const selected = ref<string>()
const trigger = ref<HTMLElement>()
const loading = ref(true)
const failed = ref(false)

async function refresh() {
  loading.value = true
  failed.value = false
  try {
    const response = await auth.fetchWithAuth<IntegrationCatalogEntry[] | { providers: IntegrationCatalogEntry[] }>('/api/providers')
    entries.value = Array.isArray(response) ? response : response.providers
  }
  catch {
    entries.value = []
    failed.value = true
  }
  finally {
    loading.value = false
  }
}

function entry(id: string) {
  return entries.value.find(item => item.id === id)
}

function status(id: string) {
  if (loading.value) return 'Checking…'
  const connected = entry(id)?.connected
  if (connected === undefined) return 'Status unavailable'
  if (id === 'openai-api') return connected ? 'Key configured' : 'Key required'
  return connected ? 'Account connected' : 'Sign-in required'
}

function open(id: string, event: MouseEvent) {
  trigger.value = event.currentTarget as HTMLElement
  selected.value = id
}

async function close() {
  selected.value = undefined
  await nextTick()
  trigger.value?.focus()
}

onMounted(refresh)
</script>

<template>
  <div class="mx-auto w-full max-w-3xl space-y-5 p-6">
    <h1 class="text-xl font-semibold">Providers</h1>
    <div v-if="failed" class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-destructive">Could not load provider connection status.</p>
      <button type="button" class="rounded-md border px-3 py-1 text-sm" @click="refresh">Retry</button>
    </div>
    <section v-for="provider in providers" :key="provider.id" class="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
      <div class="space-y-1">
        <h2 class="font-medium">{{ provider.label }}</h2>
        <p class="text-sm text-muted-foreground">{{ provider.description }}</p>
        <p class="text-sm" aria-live="polite">{{ status(provider.id) }}</p>
      </div>
      <button type="button" class="rounded-md border px-3 py-2 text-sm hover:bg-muted" @click="open(provider.id, $event)">
        {{ provider.action }}
      </button>
    </section>
    <CodexUsagePanel />
    <OpenAiApiKeySetupDialog v-if="selected === 'openai-api'" open :connected="Boolean(entry('openai-api')?.connected)" @close="close" @connected="refresh" />
    <CodexSetupDialog v-if="selected === 'openai-codex'" open :connected="Boolean(entry('openai-codex')?.connected)" @close="close" @connected="refresh" />
  </div>
</template>
