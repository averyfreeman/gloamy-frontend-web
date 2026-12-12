<script setup lang="ts">
import { computed, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import DiscardChangesDialog from '@/components/DiscardChangesDialog.vue'
import { useAuthStore } from '@/stores/auth'

export interface BackendAvailability {
  key: string
  available: boolean
  reason?: string
}

export interface MemorySettings {
  configured_backend: string
  running_backend: string
  backend_options: string[]
  backend_availability?: BackendAvailability[]
  revision: string
  restart_required: boolean
}

const auth = useAuthStore()
const discardDialog = ref<InstanceType<typeof DiscardChangesDialog>>()
const path = '/api/settings/memory'
const settings = ref<MemorySettings>()
const draft = ref('')
const busy = ref(false)
const error = ref('')
const message = ref('')

const availabilityMap = computed<Record<string, BackendAvailability>>(() => {
  const entries = settings.value?.backend_availability ?? []
  return Object.fromEntries(entries.map(item => [item.key, item]))
})

const unavailableBackends = computed<BackendAvailability[]>(() =>
  (settings.value?.backend_availability ?? []).filter(item => !item.available),
)

function isBackendAvailable(key: string): boolean {
  const entry = availabilityMap.value[key]
  return entry ? entry.available : true
}

function backendReason(key: string): string | undefined {
  return availabilityMap.value[key]?.reason
}

const draftUnavailable = computed(() =>
  Boolean(draft.value) && !isBackendAvailable(draft.value),
)

const dirty = computed(() =>
  settings.value !== undefined && draft.value !== settings.value.configured_backend,
)

onBeforeRouteLeave(() =>
  !busy.value && (!dirty.value || (discardDialog.value?.ask() ?? false)),
)

function adopt(next: MemorySettings) {
  settings.value = next
  draft.value = next.configured_backend
}

async function load() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    adopt(await auth.fetchWithAuth<MemorySettings>(path))
  }
  catch {
    error.value = 'Could not load Memory settings from this daemon.'
  }
  finally {
    busy.value = false
  }
}

function opened(event: Event) {
  if ((event.currentTarget as HTMLDetailsElement).open && !settings.value) {
    void load()
  }
}

async function save() {
  if (!settings.value || busy.value || !dirty.value || draftUnavailable.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    adopt(await auth.fetchWithAuth<MemorySettings>(path, {
      method: 'PATCH',
      body: JSON.stringify({ backend: draft.value, revision: settings.value.revision }),
    }))
    message.value = 'Memory settings saved.'
  }
  catch (cause) {
    error.value = cause instanceof Error && cause.message.startsWith('API 409:')
      ? 'Memory settings changed. Reload before saving again.'
      : cause instanceof Error && cause.message.includes('not installed on PATH')
        ? cause.message
        : 'Could not save Memory settings.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <DiscardChangesDialog ref="discardDialog" description="Your Memory settings will be lost if you leave this page." />
  <details class="rounded-lg border border-border/60 p-3" @toggle="opened">
    <summary class="cursor-pointer font-medium">Memory backend settings</summary>
    <div class="mt-3 space-y-3">
      <p v-if="busy && !settings" role="status">Loading Memory settings…</p>
      <p v-if="error" role="alert" class="text-destructive">{{ error }}</p>
      <p v-if="message" role="status">{{ message }}</p>
      <p v-if="settings" class="text-muted-foreground">
        Running backend: {{ settings.running_backend }}.
        <span v-if="settings.restart_required">Restart the daemon to apply the selected storage backend.</span>
      </p>
      <form v-if="settings" class="flex flex-wrap items-end gap-3" @submit.prevent="save">
        <label class="flex flex-col gap-1">
          <span class="text-sm font-medium text-foreground">Storage backend</span>
          <select
            v-model="draft"
            :disabled="busy"
            aria-label="Storage backend"
            class="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            <option
              v-if="!settings.backend_options.includes(settings.configured_backend)"
              :value="settings.configured_backend"
            >
              {{ settings.configured_backend }} (current)
            </option>
            <option
              v-for="backend in settings.backend_options"
              :key="backend"
              :value="backend"
              :disabled="!isBackendAvailable(backend)"
            >
              {{ isBackendAvailable(backend)
                ? backend
                : `${backend} (${backendReason(backend) ?? 'Not installed on PATH'})` }}
            </option>
          </select>
        </label>
        <button
          type="submit"
          :disabled="busy || !dirty || draftUnavailable"
          class="rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          Save backend
        </button>
      </form>
      <ul
        v-if="settings && unavailableBackends.length > 0"
        class="space-y-1 text-xs text-muted-foreground/80"
      >
        <li
          v-for="item in unavailableBackends"
          :key="item.key"
          class="flex items-center gap-1.5 opacity-75"
        >
          <span class="font-mono text-muted-foreground">{{ item.key }}</span>
          <span>— {{ item.reason ?? 'Not installed on PATH' }} (disabled)</span>
        </li>
      </ul>
      <button v-if="error" type="button" :disabled="busy" class="rounded-md border px-3 py-2 hover:bg-muted" @click="load">Reload settings</button>
    </div>
  </details>
</template>
