<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import {
  openAiCredentialRequest,
  openAiApiCredentialState,
  verifyOpenAiApiCredential,
  type OpenAiApiCredentialStatus,
  type OpenAiApiCredentialVerification,
} from '@/lib/openai-credential'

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
const status = ref<OpenAiApiCredentialStatus | null>(null)
const verification = ref<OpenAiApiCredentialVerification | null>(null)
const error = ref('')
const busy = ref(false)
let ownerLogout: Promise<void> | null = null

const ownerAccessRequired = computed(() => auth.sharedSession && !auth.ownerToken)
const credentialState = computed(() => openAiApiCredentialState(status.value, verification.value))
const statusMessage = computed(() => {
  if (credentialState.value === 'unconfigured')
    return 'No OpenAI API key is configured.'
  if (credentialState.value === 'verified') {
    return status.value?.selected
      ? 'OpenAI accepted this key. OpenAI API-key authentication is selected.'
      : 'OpenAI accepted this key, but ChatGPT sign-in is selected for the daemon.'
  }
  if (credentialState.value === 'invalid')
    return 'OpenAI rejected this key. Check whether it is valid and has not expired.'
  if (credentialState.value === 'insufficient_permissions')
    return 'OpenAI accepted the credential but denied access to the models endpoint. Check project or organization permissions.'
  if (credentialState.value === 'unavailable')
    return 'The key could not be verified because OpenAI could not be reached. Its validity is unknown.'
  const sourceMessage = status.value?.source === 'environment'
    ? status.value.stored
      ? 'The daemon uses an environment key. A config key is also available for removal; the environment value remains managed on the host.'
      : 'The daemon reads this key from its environment; Gloamy cannot reveal or remove that value here.'
    : 'The key is stored in daemon configuration and encrypted at rest when secret encryption is enabled.'
  if (credentialState.value === 'configured')
    return `${sourceMessage} ChatGPT sign-in is currently selected.`
  return `${sourceMessage} OpenAI API-key authentication is selected; this key has not been verified yet.`
})

watch(() => props.open, (isOpen) => {
  if (isOpen) {
    void nextTick(() => {
      if (dialogElement.value && !dialogElement.value.open)
        dialogElement.value.showModal()
    })
    if (!auth.sharedSession || auth.ownerToken)
      void loadStatus()
  }
  else {
    void closeOwnerSettings()
  }
}, { immediate: true })

async function loadStatus() {
  if (auth.sharedSession && !auth.ownerToken)
    return
  busy.value = true
  error.value = ''
  verification.value = null
  try {
    status.value = await credentialRequest<OpenAiApiCredentialStatus>('/api/integrations/openai-api/credential')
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
    status.value = await credentialRequest<OpenAiApiCredentialStatus>('/api/integrations/openai-api/credential')
  }
  catch {
    error.value = 'Owner code was rejected or expired. Run `gloamyd --config-dir <DAEMON_CONFIG_DIR> owner-code` on the host with the shared daemon config and try the new code.'
  }
  finally {
    busy.value = false
  }
}

async function verifyKey() {
  if (!status.value?.configured || busy.value)
    return
  busy.value = true
  error.value = ''
  verification.value = null
  try {
    verification.value = await verifyOpenAiApiCredential<OpenAiApiCredentialVerification>(credentialRequest)
  }
  catch {
    error.value = 'Could not contact the daemon to verify the OpenAI API key.'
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
    status.value = await credentialRequest<OpenAiApiCredentialStatus>('/api/integrations/openai-api/credential', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: value }),
    })
    apiKey.value = ''
    verification.value = null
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
  if (busy.value || !status.value?.stored)
    return
  busy.value = true
  error.value = ''
  try {
    status.value = await credentialRequest<OpenAiApiCredentialStatus>('/api/integrations/openai-api/credential', {
      method: 'DELETE',
    })
    verification.value = null
    emit('connected')
  }
  catch {
    error.value = 'Could not remove the OpenAI API key from daemon configuration.'
  }
  finally {
    busy.value = false
  }
}

function credentialRequest<T = unknown>(path: string, options?: RequestInit): Promise<T> {
  return openAiCredentialRequest(
    auth.sharedSession,
    auth.fetchWithAuth,
    auth.fetchWithOwnerAuth,
    path,
    options,
  )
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
        <button
          v-if="status?.configured"
          type="button"
          class="rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-50"
          :disabled="busy"
          @click="verifyKey"
        >
          Verify key
        </button>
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
          <button v-if="status?.stored" type="button" class="rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-50" :disabled="busy" @click="clearKey">Remove stored key</button>
        </div>
      </template>

      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    </div>
  </dialog>
</template>
