<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

interface Profile {
  id: string
  name: string
  platform: string
}

interface ProfilePreview extends Profile {
  catalog_revision: string
  host_supported: boolean
  ready: boolean
  domains?: string[]
  example?: string
  inventory_count?: number
  skills: { id: string; optional?: boolean; guidance?: string; status: 'ready' | 'missing' | 'invalid' | 'changed' | 'app_missing' }[]
}

const auth = useAuthStore()
const router = useRouter()
const profiles = ref<Profile[]>()
const preview = ref<ProfilePreview>()
const busy = ref(false)
const error = ref('')
const labels: Record<ProfilePreview['skills'][number]['status'], string> = {
  ready: 'Matches catalog',
  missing: 'Missing',
  invalid: 'Invalid package',
  changed: 'Differs from reviewed package',
  app_missing: 'App not installed',
}

async function loadProfiles() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await auth.fetchWithAuth<{ profiles: Profile[] }>('/api/profiles')
    profiles.value = result.profiles
  }
  catch {
    error.value = 'Could not load skill profiles.'
  }
  finally {
    busy.value = false
  }
}

async function inspect(profile: Profile) {
  busy.value = true
  error.value = ''
  preview.value = undefined
  try {
    preview.value = await auth.fetchWithAuth<ProfilePreview>(`/api/profiles/${encodeURIComponent(profile.id)}`)
  }
  catch {
    error.value = 'Could not preview this profile.'
  }
  finally {
    busy.value = false
  }
}

async function startConversation() {
  const profile = preview.value
  if (!profile?.ready || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await auth.fetchWithAuth<{ thread_id: string }>(
      `/api/profiles/${encodeURIComponent(profile.id)}/conversations`,
      { method: 'POST' },
    )
    await router.push({ path: '/cowork', query: { thread: result.thread_id } })
  }
  catch {
    error.value = 'Could not start the conversation. Refresh the profile and try again.'
  }
  finally {
    busy.value = false
  }
}

function opened(event: Event) {
  if ((event.currentTarget as HTMLDetailsElement).open && !profiles.value) {
    void loadProfiles()
  }
}

function readySkillCount(skills: ProfilePreview['skills']) {
  return skills.filter(skill => skill.status === 'ready').length
}
</script>

<template>
  <details class="rounded-xl border p-4" @toggle="opened">
    <summary class="cursor-pointer font-medium">Skill profiles</summary>
    <div class="mt-3 space-y-3">
      <p v-if="busy" role="status" class="text-sm">Loading skill profile information…</p>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <button v-if="error && !profiles" type="button" class="rounded-md border px-3 py-2 text-sm" @click="loadProfiles">Retry</button>
      <p v-if="profiles?.length === 0" class="text-sm text-muted-foreground">No profiles available.</p>
      <button
        v-for="profile in profiles"
        :key="profile.id"
        type="button"
        :disabled="busy"
        class="rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
        @click="inspect(profile)"
      >
        Preview {{ profile.name }}
      </button>
      <section v-if="preview" class="space-y-2" aria-label="Profile preview">
        <p class="text-sm">
          <template v-if="!preview.host_supported">Requires a macOS daemon.</template>
          <template v-else-if="preview.ready && preview.platform === 'macos'">All required packages are staged.</template>
          <template v-else-if="preview.ready">{{ readySkillCount(preview.skills) }} reviewed skills available; {{ preview.inventory_count }} source skills indexed across these domains.</template>
          <template v-else>Stage the reviewed packages in the daemon’s workspace to make this profile ready.</template>
        </p>
        <p v-if="preview.domains" class="text-sm text-muted-foreground">Source domains: {{ preview.domains.join(', ') }}</p>
        <p v-if="preview.example" class="text-sm">Example: {{ preview.example }}</p>
        <ul class="divide-y rounded-lg border">
          <li v-for="skill in preview.skills" :key="skill.id" class="flex flex-wrap justify-between gap-2 p-3 text-sm">
            <span>{{ skill.id }}<span v-if="skill.optional" class="ml-2 text-muted-foreground">(optional)</span></span>
            <span v-if="!skill.guidance" class="text-muted-foreground">{{ labels[skill.status] }}</span>
            <p v-if="skill.guidance" class="w-full text-muted-foreground">{{ skill.guidance }}</p>
          </li>
        </ul>
        <p class="break-all text-xs text-muted-foreground">Catalog revision {{ preview.catalog_revision }}</p>
        <button
          v-if="preview.ready"
          type="button"
          :disabled="busy"
          class="rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
          @click="startConversation"
        >Start new conversation with {{ preview.name }}</button>
      </section>
    </div>
  </details>
</template>
