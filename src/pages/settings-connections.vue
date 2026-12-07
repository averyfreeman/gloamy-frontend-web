<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const channels = ref<Record<string, boolean>>({})
const loading = ref(true)
const failed = ref(false)
const supported = ['Telegram', 'IRC', 'Matrix', 'WhatsApp', 'WhatsApp Web', 'WeChat', 'WeCom']

const visibleChannels = computed(() => supported.filter(name => Object.hasOwn(channels.value, name)))

async function refresh() {
  loading.value = true
  failed.value = false
  try {
    const status = await auth.fetchWithAuth<{ channels?: Record<string, boolean> }>('/api/status')
    channels.value = status.channels ?? {}
  }
  catch {
    failed.value = true
  }
  finally {
    loading.value = false
  }
}

onMounted(refresh)
</script>

<template>
  <div class="mx-auto w-full max-w-3xl space-y-5 p-6">
    <h1 class="text-xl font-semibold">Connections</h1>
    <div class="flex flex-wrap gap-3">
      <RouterLink to="/cowork" class="rounded-md border px-3 py-2 text-sm hover:bg-muted">Open chat</RouterLink>
      <RouterLink to="/authentication" class="rounded-md border px-3 py-2 text-sm hover:bg-muted">Manage device pairing</RouterLink>
    </div>
    <p v-if="loading" role="status" class="text-sm text-muted-foreground">Checking daemon configuration…</p>
    <div v-else-if="failed" class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-destructive">Could not load channel configuration.</p>
      <button type="button" class="rounded-md border px-3 py-1 text-sm" @click="refresh">Retry</button>
    </div>
    <p v-else-if="visibleChannels.length === 0" class="text-sm text-muted-foreground">This daemon did not report any supported channels.</p>
    <dl v-else class="divide-y rounded-xl border">
      <div v-for="name in visibleChannels" :key="name" class="flex justify-between gap-4 p-4">
        <dt>{{ name }}</dt>
        <dd class="text-sm text-muted-foreground">{{ channels[name] ? 'Configured' : 'Not configured' }}</dd>
      </div>
    </dl>
    <p v-if="!loading && !failed" class="text-sm text-muted-foreground">Channel setup is managed on the daemon host.</p>
  </div>
</template>
