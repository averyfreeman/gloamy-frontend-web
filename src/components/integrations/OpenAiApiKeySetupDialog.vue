<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'

type CredentialSource = 'none' | 'config' | 'environment'

interface CredentialStatus {
  configured: boolean
  source: CredentialSource
}

const props = defineProps<{
  open: boolean
  connected: boolean
}>()

const emit = defineEmits<{
  close: []
  connected: []
}>()

const auth = useAuthStore()
const dialogElement = ref<HTMLDialogElement | null>(null)
const ownerCode = ref('')
const apiKey = ref('')
const status = ref<CredentialStatus | null>(null)
const error = ref('')
const busy = ref(false)
let ownerLogout: Promise<void> | null = null

const ownerAccessRequired = computed(() => auth.sharedSession && !auth.ownerToken)
const statusMessage = computed(() => {
  if (!status.value || status.value.source === 'none')
    return 'No OpenAI API key is configured.'
  if (status.value.source === 'environment')
    return 'The daemon reads OPENAI_API_KEY from its environment. Gloamy cannot reveal or remove that value here.'
  return 'The key is stored in the daemon configuration and encrypted at rest when secret encryption is enabled.'
})

watch(() => props.open, (isOpen) => {
  if (isOpen) {
    void nextTick(() => {
      if (dialogElement.value && !dialogElement.value.open)
        dialogElement.value.showModal()
    })
    if (auth.ownerToken)
      void loadStatus()
  }
  else {
    void closeOwnerSettings()
  }
}, { immediate: true })

async function loadStatus() {
  if (!auth.ownerToken)
    return
  busy.value = true
  error.value = ''
  try {
    status.value = await auth.fetchWithOwnerAuth<CredentialStatus>('/api/integrations/openai-api/credential')
  }
  catch {
    error.value = 'Could not read the daemon credential status.'
  }
  finally {
    busy.value = false
  }
}

async function unlockOwnerSettings() {
  if (!ownerCode.value.trim() || busy.value)
    return
  busy.value = true
  error.value = ''
  try {
    await auth.exchangeOwnerCode(ownerCode.value)
    ownerCode.value = ''
    status.value = await auth.fetchWithOwnerAuth<CredentialStatus>('/api/integrations/openai-api/credential')
  }
  catch {
    error.value = 'Owner code was rejected or expired. Run `gloamyd --config-dir <DAEMON_CONFIG_DIR> owner-code` on the host with the shared daemon config and try the new code.'
  }
  finally {
    busy.value = false
  }
}

async function saveKey() {
  const value = apiKey.value.trim()
  if (!value || busy.value)
    return
  busy.value = true
  error.value = ''
  try {
    status.value = await auth.fetchWithOwnerAuth<CredentialStatus>('/api/integrations/openai-api/credential', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: value }),
    })
    apiKey.value = ''
    emit('connected')
  }
  catch {
    error.value = 'Could not save the OpenAI API key. Check daemon connectivity and try again.'
  }
  finally {
    busy.value = false
  }
}

async function clearKey() {
  if (busy.value || status.value?.source !== 'config')
    return
  busy.value = true
  error.value = ''
  try {
    status.value = await auth.fetchWithOwnerAuth<CredentialStatus>('/api/integrations/openai-api/credential', {
      method: 'DELETE',
    })
    emit('connected')
  }
  catch {
    error.value = 'Could not remove the OpenAI API key from daemon configuration.'
  }
  finally {
    busy.value = false
  }
}

function closeOwnerSettings(): Promise<void> {
  if (ownerLogout)
    return ownerLogout
  ownerLogout = auth.logoutOwner().catch(() => {}).finally(() => {
    ownerLogout = null
  })
  return ownerLogout
}

function closeSetup() {
  dialogElement.value?.close()
  void closeOwnerSettings()
  emit('close')
}

onBeforeUnmount(() => {
  void closeOwnerSettings()
})
</script>

<template>
  <dialog
    ref="dialogElement"
    aria-labelledby="openai-api-key-title"
    class="m-auto w-[min(36rem,calc(100vw-2rem))] max-w-none rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60"
    @cancel="closeSetup"
  >
    <div class="space-y-5 p-6">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 id="openai-api-key-title" class="text-lg font-semibold">OpenAI API key</h2>
          <p class="mt-1 text-sm text-muted-foreground">API key billing is separate from ChatGPT sign-in.</p>
        </div>
        <button type="button" class="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted" aria-label="Close" @click="closeSetup">×</button>
      </div>

      <section v-if="ownerAccessRequired" class="space-y-3">
        <p class="text-sm">OpenAI credentials belong to the host owner. On the daemon host, run <code class="rounded bg-muted px-1">gloamyd --config-dir &lt;DAEMON_CONFIG_DIR&gt; owner-code</code> with the shared daemon's config directory. Omit <code>--config-dir</code> for the default directory, then paste the one-time code here.</p>
        <label for="openai-owner-code" class="block text-sm font-medium">Host-owner code</label>
        <input id="openai-owner-code" v-model="ownerCode" autocomplete="one-time-code" class="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono" @keydown.enter.prevent="unlockOwnerSettings">
        <button type="button" class="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" :disabled="busy || !ownerCode.trim()" @click="unlockOwnerSettings">Unlock settings</button>
      </section>

      <template v-else>
        <p v-if="status" class="text-sm text-muted-foreground">{{ statusMessage }}</p>
        <div class="space-y-2">
          <label for="openai-api-key" class="block text-sm font-medium">API key</label>
          <input
            id="openai-api-key"
            v-model="apiKey"
            type="password"
            autocomplete="new-password"
            placeholder="Paste a new key"
            class="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono"
          >
          <p class="text-xs text-muted-foreground">The key is sent directly to the daemon and is never returned by the API.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" :disabled="busy || !apiKey.trim()" @click="saveKey">Save key</button>
          <button v-if="status?.source === 'config'" type="button" class="rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-50" :disabled="busy" @click="clearKey">Remove stored key</button>
        </div>
      </template>

      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    </div>
  </dialog>
</template>
