<script setup lang="ts">
import { ref } from 'vue'
import { Icon } from '@iconify/vue'
import type { WorkProductManifest } from '@/lib/triage'

const props = defineProps<{
  manifest: WorkProductManifest
}>()

const emit = defineEmits<{
  backToAction: []
  newRequest: []
}>()

const expandedArtifactIds = ref<string[]>(
  props.manifest.artifacts.slice(0, 1).map(a => a.id),
)
const copiedId = ref<string | null>(null)

function toggleArtifact(id: string) {
  expandedArtifactIds.value = expandedArtifactIds.value.includes(id)
    ? expandedArtifactIds.value.filter(x => x !== id)
    : [...expandedArtifactIds.value, id]
}

async function copyText(id: string, text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copiedId.value = id
    setTimeout(() => {
      if (copiedId.value === id) copiedId.value = null
    }, 1800)
  }
  catch {
    // ignore clipboard errors
  }
}

function exportMarkdownBundle() {
  const m = props.manifest
  const lines: string[] = [
    `# Owly Delivery Packet`,
    `Generated: ${m.generated_at}`,
    `Steps completed: ${m.completed_steps} / ${m.total_steps}`,
    ``,
    `## Deliverables`,
  ]
  for (const art of m.artifacts) {
    lines.push(
      ``,
      `### Step ${art.step_number}: ${art.title} (${art.audience === 'external' ? 'Customer-Facing' : 'Internal Only'})`,
      art.path ? `Source: \`${art.path}\`` : '',
      ``,
      art.preview,
    )
  }
  if (m.changelog.length) {
    lines.push(``, `## Activity Changelog`)
    for (const ch of m.changelog) {
      lines.push(`- [Step ${ch.step_number} · ${ch.status.toUpperCase()}] ${ch.summary}`)
    }
  }
  if (m.open_items.length) {
    lines.push(``, `## Open Follow-Ups`)
    for (const item of m.open_items) {
      lines.push(`- ${item}`)
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `owly-results-${new Date().toISOString().slice(0, 10)}.md`
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="space-y-5">
    <!-- Top Results Summary Header -->
    <div class="rounded-3xl border border-emerald-500/30 bg-card p-6 space-y-4 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Icon icon="hugeicons:checkmark-badge-01" class="size-5" />
          </span>
          <div>
            <h2 class="text-base font-semibold">Work Product &amp; Activity Summary</h2>
            <p class="text-xs text-muted-foreground">
              Built directly from completed steps and observed runtime actions ({{ manifest.completed_steps }} of {{ manifest.total_steps }} steps finished).
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
            @click="emit('backToAction')"
          >
            <span>← Action Room</span>
          </button>
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
            @click="exportMarkdownBundle"
          >
            <Icon icon="hugeicons:download-01" class="size-3.5" />
            <span>Export Packet (.md)</span>
          </button>
        </div>
      </div>

      <!-- 4 At-a-Glance Counters -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="rounded-2xl border border-border/70 bg-background/60 p-3">
          <div class="text-[11px] text-muted-foreground">Deliverables</div>
          <div class="mt-0.5 text-lg font-semibold">{{ manifest.artifacts.length }}</div>
        </div>
        <div class="rounded-2xl border border-border/70 bg-background/60 p-3">
          <div class="text-[11px] text-muted-foreground">Actions Logged</div>
          <div class="mt-0.5 text-lg font-semibold">{{ manifest.changelog.length }}</div>
        </div>
        <div class="rounded-2xl border border-border/70 bg-background/60 p-3">
          <div class="text-[11px] text-muted-foreground">Scheduled Later</div>
          <div class="mt-0.5 text-lg font-semibold">{{ manifest.scheduled_items.length }}</div>
        </div>
        <div class="rounded-2xl border border-border/70 bg-background/60 p-3">
          <div class="text-[11px] text-muted-foreground">Open Follow-Ups</div>
          <div class="mt-0.5 text-lg font-semibold">{{ manifest.open_items.length }}</div>
        </div>
      </div>
    </div>

    <!-- 1. Deliverables & Artifacts -->
    <section class="rounded-3xl border border-border bg-card p-6 space-y-3 shadow-sm">
      <h3 class="text-sm font-semibold">Deliverables &amp; Artifacts</h3>

      <div v-if="!manifest.artifacts.length" class="text-xs text-muted-foreground">
        No deliverables were recorded for this run.
      </div>

      <div
        v-for="art in manifest.artifacts"
        :key="art.id"
        class="rounded-2xl border border-border bg-background overflow-hidden"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div class="min-w-0 flex items-center gap-2">
            <span class="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
              Step {{ art.step_number }}
            </span>
            <span class="truncate text-sm font-semibold">{{ art.title }}</span>
            <span
              class="rounded-full px-2 py-0.5 text-[10px] font-medium"
              :class="art.audience === 'external'
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'bg-blue-500/10 text-blue-700 dark:text-blue-300'"
            >
              {{ art.audience === 'external' ? 'Customer-Facing' : 'Internal Only' }}
            </span>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
              @click="copyText(art.id, art.preview)"
            >
              {{ copiedId === art.id ? 'Copied ✓' : 'Copy' }}
            </button>
            <button
              type="button"
              class="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-muted"
              @click="toggleArtifact(art.id)"
            >
              {{ expandedArtifactIds.includes(art.id) ? 'Hide' : 'Preview' }}
            </button>
          </div>
        </div>

        <div
          v-if="expandedArtifactIds.includes(art.id)"
          class="border-t border-border/70 bg-muted/20 p-4 space-y-2"
        >
          <div v-if="art.path" class="font-mono text-[11px] text-muted-foreground">
            Reference: {{ art.path }}
          </div>
          <div class="whitespace-pre-line text-sm leading-relaxed text-foreground">
            {{ art.preview }}
          </div>
        </div>
      </div>
    </section>

    <!-- 2. Activity Changelog -->
    <section class="rounded-3xl border border-border bg-card p-6 space-y-3 shadow-sm">
      <h3 class="text-sm font-semibold">Activity Changelog</h3>
      <div class="divide-y divide-border/60 rounded-2xl border border-border bg-background">
        <div
          v-for="(entry, idx) in manifest.changelog"
          :key="`${entry.step_number}-${idx}`"
          class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
        >
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              Step {{ entry.step_number }}
            </span>
            <span class="text-foreground">{{ entry.summary }}</span>
          </div>
          <span
            class="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase"
            :class="entry.status === 'pass'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : entry.status === 'blocked'
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'"
          >
            {{ entry.status }}
          </span>
        </div>
      </div>
    </section>

    <!-- 3. Scheduled & Deferred Items -->
    <section v-if="manifest.scheduled_items.length" class="rounded-3xl border border-border bg-card p-6 space-y-3 shadow-sm">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-semibold">Scheduled &amp; Deferred Items</h3>
        <router-link to="/scheduled" class="text-xs font-medium text-primary hover:underline">
          Manage in Scheduled →
        </router-link>
      </div>
      <div class="space-y-2">
        <div
          v-for="item in manifest.scheduled_items"
          :key="item.id"
          class="flex items-center justify-between rounded-2xl border border-border bg-background px-4 py-3 text-xs"
        >
          <span class="font-medium">{{ item.label }}</span>
          <span class="font-mono text-muted-foreground">{{ item.schedule }}</span>
        </div>
      </div>
    </section>

    <!-- 4. Open Items & Follow-Ups -->
    <section v-if="manifest.open_items.length" class="rounded-3xl border border-amber-500/35 bg-amber-500/5 p-6 space-y-2.5">
      <h3 class="text-sm font-semibold text-amber-800 dark:text-amber-200">Open Follow-Ups</h3>
      <ul class="list-disc pl-5 space-y-1 text-xs text-foreground">
        <li v-for="item in manifest.open_items" :key="item">{{ item }}</li>
      </ul>
    </section>

    <div class="flex justify-end">
      <button
        type="button"
        class="rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold hover:bg-muted"
        @click="emit('newRequest')"
      >
        Start Another Request
      </button>
    </div>
  </div>
</template>
