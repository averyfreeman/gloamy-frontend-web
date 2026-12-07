<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { Icon } from '@iconify/vue'
import { onBeforeRouteLeave } from 'vue-router'
import DiscardChangesDialog from '@/components/DiscardChangesDialog.vue'
import { useAuthStore } from '@/stores/auth'

import { SCHEMA_FIELDS, sectionMeta, type ConfigEntry, type ConfigSection, type SchemaField } from '@/lib/config-schema'

const auth = useAuthStore()
const discardDialog = ref<InstanceType<typeof DiscardChangesDialog>>()
const loading = ref(true)
const saving = ref(false)
const error = ref<string | null>(null)
const saveSuccess = ref(false)
const restartRequired = ref(false)
const rawConfig = ref('')
const originalConfig = ref('')
const searchQuery = ref('')
const activeSection = ref('General')
const editingValueCell = ref<string | null>(null)
const editDraft = ref('')
const externalChangeDetected = ref(false)
let syncInterval: ReturnType<typeof setInterval> | null = null



const hasChanges = computed(() => rawConfig.value !== originalConfig.value)
const memoryBackendOptions = SCHEMA_FIELDS.memory?.find(field => field.key === 'backend')?.options ?? []

onBeforeRouteLeave(() => {
  if (saving.value) return false
  return !(hasChanges.value || editingValueCell.value)
    || (discardDialog.value?.ask() ?? false)
})

function cellId(entry: ConfigEntry): string {
  return `${entry.section}:${entry.lineIndex}`
}

function isApiLikeKey(key: string): boolean {
  return key.toLowerCase().includes('api')
}

function isMaskedPlaceholder(value: string): boolean {
  return value.includes('***') || value.includes('•••')
}

function displayValue(entry: ConfigEntry): string {
  if (isApiLikeKey(entry.key)) {
    return '••••••••'
  }
  return entry.value
}

function startValueEdit(entry: ConfigEntry) {
  editingValueCell.value = cellId(entry)
  editDraft.value = isMaskedPlaceholder(entry.value) ? '' : entry.value
}

function clearEditing() {
  editingValueCell.value = null
  editDraft.value = ''
}

function detectType(value: string): ConfigEntry['type'] {
  if (value === 'true' || value === 'false') return 'boolean'
  if (value.startsWith('[')) return 'array'
  if (value.startsWith('{')) return 'object'
  if (/^-?\d+(\.\d+)?$/.test(value)) return 'number'
  return 'string'
}

function parseValue(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1)
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

// ── Add Entry Modal ───────────────────────────────────────────────

const showAddModal = ref(false)
const newEntryKey = ref('')
const newEntryValue = ref('')
const newEntrySection = ref('General')
const newEntrySectionValue = ref('')
const sectionDropdownOpen = ref(false)

const sectionSuggestions = computed(() => {
  const q = newEntrySection.value.toLowerCase()
  const allSections = sectionNames.value
  if (!q) return allSections
  return allSections.filter(n => n.toLowerCase().includes(q))
})

function selectSection(name: string) {
  newEntrySection.value = name
  sectionDropdownOpen.value = false
}

function onSectionBlur() {
  // Delay close so click on option registers first
  setTimeout(() => { sectionDropdownOpen.value = false }, 150)
}

// Schema suggestions for the currently selected section
const sectionSchemaKey = computed(() => {
  const s = newEntrySection.value
  if (s === 'General') return '_root'
  return s
})

const schemaFieldsForSection = computed<SchemaField[]>(() => {
  return SCHEMA_FIELDS[sectionSchemaKey.value] ?? []
})

const selectedSchemaField = computed<SchemaField | null>(() => {
  if (!newEntryKey.value.trim()) return null
  return schemaFieldsForSection.value.find(f => f.key === newEntryKey.value.trim()) ?? null
})

function openAddModal() {
  newEntryKey.value = ''
  newEntryValue.value = ''
  newEntrySectionValue.value = ''
  newEntrySection.value = visibleSection.value?.name ?? 'General'
  showAddModal.value = true
}

function selectSchemaField(field: SchemaField) {
  newEntryKey.value = field.key
  if (field.default) {
    const raw = field.default.replace(/^"|"$/g, '')
    newEntryValue.value = raw
  } else if (field.example) {
    const raw = field.example.replace(/^"|"$/g, '')
    newEntryValue.value = raw
  }
}

function addNewEntry() {
  if (!newEntryKey.value.trim()) return

  const sectionToUse = newEntrySection.value === 'New Section' ? newEntrySectionValue.value : newEntrySection.value
  if (!sectionToUse) return

  const lines = rawConfig.value.split('\n')
  const targetHeader = `[${sectionToUse}]`
  
  let insertionIndex = -1
  if (sectionToUse === 'General') {
    insertionIndex = lines.findIndex(l => l.trim() !== '' && !l.trim().startsWith('#') && !l.trim().startsWith('['))
    if (insertionIndex === -1) insertionIndex = lines.length
  } else {
    const headerIndex = lines.findIndex(l => l.trim() === targetHeader)
    if (headerIndex !== -1) {
      insertionIndex = lines.findIndex((l, i) => i > headerIndex && l.trim().startsWith('['))
      if (insertionIndex === -1) insertionIndex = lines.length
    } else {
      lines.push('', targetHeader)
      insertionIndex = lines.length
    }
  }

  const formattedValue = detectType(newEntryValue.value) === 'string' && !newEntryValue.value.startsWith('"')
    ? `"${newEntryValue.value}"`
    : newEntryValue.value

  lines.splice(insertionIndex, 0, `${newEntryKey.value} = ${formattedValue}`)
  rawConfig.value = lines.join('\n')
  showAddModal.value = false
}

const sections = computed<ConfigSection[]>(() => {
  const lines = rawConfig.value.split('\n')
  const sectionsMap: Record<string, ConfigEntry[]> = { '_root': [] }
  let currentSection = '_root'

  lines.forEach((line, index) => {
    const trimmed = line.trim()
    
    // Section header
    const sectionMatch = trimmed.match(/^\[([^\]]+)\]$/)
    if (sectionMatch && sectionMatch[1]) {
      currentSection = sectionMatch[1]
      if (!sectionsMap[currentSection]) {
        sectionsMap[currentSection] = []
      }
      return
    }

    // Skip comments and empty lines
    if (trimmed.startsWith('#') || trimmed === '') return

    // Key-value pair
    const kvMatch = trimmed.match(/^([^=]+)=(.*)$/)
    if (kvMatch && kvMatch[1] && kvMatch[2] !== undefined) {
      const key = kvMatch[1].trim()
      const rawValue = kvMatch[2].trim()
      const value = parseValue(rawValue)
      
      if (!sectionsMap[currentSection]) {
        sectionsMap[currentSection] = []
      }
      
      const entries = sectionsMap[currentSection]
      if (entries) {
        entries.push({
          key,
          value,
          type: detectType(rawValue),
          section: currentSection,
          rawLine: line,
          lineIndex: index,
        })
      }
    }
  })

  const result: ConfigSection[] = []
  
  for (const [name, entries] of Object.entries(sectionsMap)) {
    if (entries.length === 0) continue
    const meta = sectionMeta[name] || { icon: 'hugeicons:folder-01', description: 'Configuration section' }
    result.push({
      name: name === '_root' ? 'General' : name,
      icon: meta.icon,
      description: meta.description,
      entries,
    })
  }

  return result
})

const sectionNames = computed(() => sections.value.map(section => section.name))

const matchingSections = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  if (!query) return sections.value

  return sections.value.flatMap((section) => {
    if (section.name.toLowerCase().includes(query)) return [section]
    const entries = section.entries.filter(entry => entry.key.toLowerCase().includes(query))
    return entries.length ? [{ ...section, entries }] : []
  })
})

const visibleSection = computed(() =>
  matchingSections.value.find(section => section.name === activeSection.value)
  ?? matchingSections.value[0],
)

const filteredSections = computed(() => visibleSection.value ? [visibleSection.value] : [])

function updateEntry(entry: ConfigEntry, newValue: string) {
  const lines = rawConfig.value.split('\n')
  
  // Format value based on type
  let formattedValue = newValue
  if (entry.type === 'string' && !newValue.startsWith('"') && !newValue.startsWith('[') && !newValue.startsWith('{')) {
    formattedValue = `"${newValue}"`
  }
  
  // Replace the line
  const newLine = `${entry.key} = ${formattedValue}`
  lines[entry.lineIndex] = newLine
  rawConfig.value = lines.join('\n')

  clearEditing()
}

function toggleBoolean(entry: ConfigEntry) {
  const newValue = entry.value === 'true' ? 'false' : 'true'
  const lines = rawConfig.value.split('\n')
  lines[entry.lineIndex] = `${entry.key} = ${newValue}`
  rawConfig.value = lines.join('\n')
}

function getTypeIcon(type: ConfigEntry['type']): string {
  switch (type) {
    case 'string': return 'hugeicons:text'
    case 'number': return 'hugeicons:hashtag'
    case 'boolean': return 'hugeicons:toggle-off'
    case 'array': return 'hugeicons:list-view'
    case 'object': return 'hugeicons:code'
    default: return 'hugeicons:question'
  }
}

function getTypeColor(type: ConfigEntry['type']): string {
  switch (type) {
    case 'string': return 'text-sky-500'
    case 'number': return 'text-violet-500'
    case 'boolean': return 'text-emerald-500'
    case 'array': return 'text-amber-500'
    case 'object': return 'text-rose-500'
    default: return 'text-muted-foreground'
  }
}

async function fetchConfig(silent = false) {
  if (!silent) loading.value = true
  error.value = null
  try {
    const response = await auth.fetchWithAuth<{ format: string; content: string }>('/api/config')
    if (silent) {
      // Live sync: only update if we have no unsaved changes and file changed externally
      if (!hasChanges.value && response.content !== originalConfig.value) {
        rawConfig.value = response.content
        originalConfig.value = response.content
        externalChangeDetected.value = true
        setTimeout(() => { externalChangeDetected.value = false }, 3000)
      } else if (hasChanges.value && response.content !== originalConfig.value) {
        // File changed externally while user has unsaved edits — flag it but don't overwrite
        externalChangeDetected.value = true
      }
    } else {
      rawConfig.value = response.content
      originalConfig.value = response.content
    }
  } catch (err: any) {
    if (!silent) error.value = err.message || 'Failed to load configuration'
  } finally {
    if (!silent) loading.value = false
  }
}

function reloadFromFile() {
  externalChangeDetected.value = false
  fetchConfig(false)
}

async function saveConfig() {
  saving.value = true
  error.value = null
  saveSuccess.value = false
  try {
    const res = await auth.fetchWithAuth<{ status?: string; restart_required?: boolean }>('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: rawConfig.value,
    })
    originalConfig.value = rawConfig.value
    saveSuccess.value = true
    restartRequired.value = res?.restart_required === true
    externalChangeDetected.value = false
    setTimeout(() => {
      saveSuccess.value = false
    }, 3000)
  } catch (err: any) {
    error.value = err.message || 'Failed to save configuration'
  } finally {
    saving.value = false
  }
}

function resetChanges() {
  rawConfig.value = originalConfig.value
  externalChangeDetected.value = false
}

function handleKeyDown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 's') {
    event.preventDefault()
    if (hasChanges.value && !saving.value) {
      saveConfig()
    }
  }
}

onMounted(() => {
  fetchConfig()
  window.addEventListener('keydown', handleKeyDown)
  // Poll for external config file changes every 10 seconds
  syncInterval = setInterval(() => fetchConfig(true), 10_000)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  if (syncInterval !== null) {
    clearInterval(syncInterval)
    syncInterval = null
  }
})
</script>

<template>
  <DiscardChangesDialog ref="discardDialog" description="Your Configuration edits will be lost if you leave this page." />
  <div class="h-full flex flex-col overflow-hidden bg-background text-[15px]">
    <!-- Header -->
    <div class="flex-shrink-0 px-6 pt-6 pb-4 border-b border-border/30">
      <div class="flex items-center justify-between mb-4">
        <div class="relative max-w-md">
          <Icon icon="hugeicons:search-01" class="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            v-model="searchQuery"
            type="text"
            aria-label="Search configuration"
            placeholder="Search sections and setting names…"
            class="w-full pl-10 pr-4 py-2 text-[13px] bg-card/50 border border-border/50 rounded-xl focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/50 text-foreground placeholder:text-muted-foreground"
          />
        </div>

        <div class="flex items-center gap-2">
          <button
            v-if="hasChanges"
            @click="resetChanges"
            class="px-3 py-1.5 text-[12px] font-medium rounded-xl text-muted-foreground hover:text-foreground hover:bg-card/50 transition-colors"
          >
            Discard
          </button>
          <button
            @click="saveConfig"
            :disabled="!hasChanges || saving"
            class="px-4 py-1.5 text-[12px] font-medium rounded-xl transition-all flex items-center gap-1.5"
            :class="hasChanges
              ? 'bg-foreground text-background hover:opacity-90'
              : 'bg-card/50 text-muted-foreground cursor-not-allowed'"
          >
            <Icon v-if="saving" icon="hugeicons:loading-03" class="size-3.5 animate-spin" />
            <Icon v-else-if="saveSuccess" icon="hugeicons:tick-02" class="size-3.5" />
            <Icon v-else icon="hugeicons:floppy-disk" class="size-3.5" />
            {{ saving ? 'Saving...' : saveSuccess ? 'Saved' : 'Save' }}
          </button>
          
          <button
            @click="openAddModal"
            class="px-4 py-1.5 text-[12px] font-medium rounded-xl bg-card/50 text-foreground border border-border/50 hover:bg-card transition-all flex items-center gap-1.5"
          >
            <Icon icon="hugeicons:add-01" class="size-3.5" />
            New Entry
          </button>
        </div>
      </div>

      <label class="flex flex-wrap items-center gap-2 text-sm">
        <span>Configuration section</span>
        <select
          :value="visibleSection?.name ?? ''"
          :disabled="matchingSections.length === 0"
          class="max-w-full rounded-md border bg-background px-3 py-2 text-sm"
          @change="activeSection = ($event.target as HTMLSelectElement).value"
        >
          <option v-if="matchingSections.length === 0" value="">No matches</option>
          <option v-for="section in matchingSections" :key="section.name" :value="section.name">{{ section.name }}</option>
        </select>
      </label>
    </div>

    <!-- Content -->
    <div class="flex-1 overflow-hidden">
      <div v-if="loading" class="flex-1 flex items-center justify-center h-full">
        <Icon icon="hugeicons:loading-03" class="size-6 animate-spin text-muted-foreground" />
      </div>

      <div v-else-if="error && !rawConfig" class="flex-1 flex items-center justify-center h-full px-6">
        <div class="max-w-md w-full p-6 rounded-lg border border-border/50 bg-destructive/5 text-center">
          <Icon icon="hugeicons:alert-01" class="size-8 text-destructive mx-auto mb-3" />
          <h3 class="text-lg font-medium text-foreground mb-2">Failed to load configuration</h3>
          <p class="text-sm text-muted-foreground mb-4">{{ error }}</p>
          <button
            @click="() => fetchConfig()"
            class="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
          >
            Try Again
          </button>
        </div>
      </div>

      <div v-else class="h-full overflow-auto">
        <!-- Restart notice banner -->
        <div v-if="restartRequired" class="sticky top-0 z-10 px-6 py-2 bg-amber-500/10 border-b border-amber-500/20">
          <div class="flex items-center justify-between gap-2 text-[13px] text-amber-600 dark:text-amber-400">
            <div class="flex items-center gap-2">
              <Icon icon="hugeicons:information-circle" class="size-4 shrink-0" />
              <span>Configuration saved. Restart the daemon for provider or subsystem changes to take effect.</span>
            </div>
            <button class="text-[12px] underline hover:no-underline" @click="restartRequired = false">
              Dismiss
            </button>
          </div>
        </div>

        <!-- Error banner -->
        <div v-if="error" class="sticky top-0 z-10 px-6 py-2 border-b border-destructive/20">
          <div class="flex items-center gap-2 text-[13px] text-destructive">
            <Icon icon="hugeicons:alert-01" class="size-4" />
            <span>{{ error }}</span>
            <button @click="error = null" class="ml-auto hover:opacity-70">
              <Icon icon="hugeicons:cancel-01" class="size-4" />
            </button>
          </div>
        </div>

        <!-- External change banner -->
        <div v-if="externalChangeDetected && !hasChanges" class="sticky top-0 z-10 px-6 py-2 border-b border-border/30">
          <div class="flex items-center gap-2 text-[13px] text-foreground">
            <Icon icon="hugeicons:refresh" class="size-4 text-muted-foreground" />
            <span class="text-muted-foreground">Config file updated externally — reloaded.</span>
            <button @click="externalChangeDetected = false" class="ml-auto hover:opacity-70 text-muted-foreground">
              <Icon icon="hugeicons:cancel-01" class="size-4" />
            </button>
          </div>
        </div>
        <div v-if="externalChangeDetected && hasChanges" class="sticky top-0 z-10 px-6 py-2 border-b border-border/30">
          <div class="flex items-center gap-2 text-[13px]">
            <Icon icon="hugeicons:alert-circle" class="size-4 text-amber-500" />
            <span class="text-amber-600">Config file changed on disk while you have unsaved edits.</span>
            <button @click="reloadFromFile" class="ml-2 text-[12px] font-medium text-foreground underline underline-offset-2 hover:opacity-70">Reload from file</button>
            <button @click="externalChangeDetected = false" class="ml-auto hover:opacity-70 text-muted-foreground">
              <Icon icon="hugeicons:cancel-01" class="size-4" />
            </button>
          </div>
        </div>

        <!-- Table -->
        <div class="px-6 py-4">
          <div v-if="filteredSections.length === 0" class="flex items-center justify-center py-12">
            <p class="text-muted-foreground text-[13px]">No configuration entries found.</p>
          </div>

          <div v-else class="space-y-6">
            <section v-for="section in filteredSections" :key="section.name">
              <div class="flex items-center gap-2 mb-3">
                <Icon :icon="section.icon" class="size-4 text-muted-foreground" />
                <h2 class="text-[16px] font-medium text-foreground">{{ section.name }}</h2>
                <span class="text-[12px] text-muted-foreground">{{ section.description }}</span>
              </div>

              <!-- Table structure -->
              <div class="max-w-full overflow-x-auto rounded-xl border border-border/40 bg-card/20" role="region" :aria-label="`${section.name} configuration entries`" tabindex="0">
                <!-- Header row -->
                <div class="grid min-w-[600px] grid-cols-[1fr_80px_2fr] gap-4 px-4 py-2.5 bg-card/40 border-b border-border/30 text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                  <div>Key</div>
                  <div>Type</div>
                  <div>Value</div>
                </div>

                <!-- Data rows -->
                <div
                  v-for="entry in section.entries"
                  :key="`${section.name}-${entry.key}`"
                  class="grid min-w-[600px] grid-cols-[1fr_80px_2fr] gap-4 px-4 py-3 border-b border-border/20 last:border-0 hover:bg-card/30 transition-colors group"
                >
                  <!-- Key -->
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="font-mono text-[13px] text-foreground truncate" :title="entry.key">
                      {{ entry.key }}
                    </span>
                  </div>

                  <!-- Type badge -->
                  <div class="flex items-center">
                    <span
                      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-card/60"
                      :class="getTypeColor(entry.type)"
                    >
                      <Icon :icon="getTypeIcon(entry.type)" class="size-3" />
                      {{ entry.type }}
                    </span>
                  </div>

                  <!-- Value -->
                  <div class="flex items-center min-w-0">
                    <!-- Boolean toggle -->
                    <select
                      v-if="entry.section === 'memory' && entry.key === 'backend' && entry.type === 'string'"
                      :value="entry.value"
                      aria-label="Memory backend"
                      class="max-w-full rounded-md border bg-background px-3 py-2 text-sm"
                      @change="updateEntry(entry, ($event.target as HTMLSelectElement).value)"
                    >
                      <option v-if="!memoryBackendOptions.includes(entry.value)" :value="entry.value">{{ entry.value }} (current)</option>
                      <option v-for="backend in memoryBackendOptions" :key="backend" :value="backend">{{ backend }}</option>
                    </select>
                    <template v-else-if="entry.type === 'boolean'">
                      <button
                        @click="toggleBoolean(entry)"
                        class="flex items-center gap-2 px-3 py-1 rounded-lg transition-colors hover:bg-card/40"
                        :class="entry.value === 'true' ? 'text-emerald-600' : 'text-muted-foreground'"
                      >
                        <Icon
                          :icon="entry.value === 'true' ? 'hugeicons:toggle-on' : 'hugeicons:toggle-off'"
                          class="size-5"
                        />
                        <span class="text-[13px] font-medium">{{ entry.value }}</span>
                      </button>
                    </template>

                    <!-- Editable text input -->
                    <template v-else-if="editingValueCell === cellId(entry)">
                      <input
                        v-model="editDraft"
                        @blur="updateEntry(entry, editDraft)"
                        @keydown.enter.prevent="updateEntry(entry, editDraft)"
                        @keydown.escape.prevent="clearEditing"
                        autofocus
                        class="flex-1 px-3 py-1.5 font-mono text-[13px] bg-card/60 border border-primary/50 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground"
                      />
                    </template>

                    <!-- Display value (click to edit) -->
                    <template v-else>
                      <button
                        @click="startValueEdit(entry)"
                        class="flex-1 text-left px-3 py-1.5 font-mono text-[13px] text-foreground bg-transparent hover:bg-card/40 rounded-lg transition-colors truncate group-hover:bg-card/40"
                      >
                        <span v-if="isApiLikeKey(entry.key) || (entry.type === 'string' && isMaskedPlaceholder(entry.value))" class="text-muted-foreground italic">
                          {{ displayValue(entry) }}
                        </span>
                        <span v-else-if="entry.type === 'array' || entry.type === 'object'" class="text-muted-foreground">
                          {{ displayValue(entry).length > 50 ? displayValue(entry).slice(0, 50) + '...' : displayValue(entry) }}
                        </span>
                        <span v-else>{{ displayValue(entry) || '(empty)' }}</span>
                      </button>
                      <button
                        @click="startValueEdit(entry)"
                        class="ml-2 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-card/50 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                        aria-label="Edit value"
                        title="Edit value"
                      >
                        <Icon
                          icon="hugeicons:pencil-edit-01"
                          class="size-3.5"
                        />
                      </button>
                    </template>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <!-- Footer -->
        <div class="sticky bottom-0 px-6 py-2 border-t border-border/30 bg-background/95 backdrop-blur flex items-center justify-between text-[11px] text-muted-foreground">
          <div class="flex items-center gap-4">
            <span class="flex items-center gap-1">
              <Icon icon="hugeicons:keyboard" class="size-3.5" />
              <kbd class="px-1.5 py-0.5 bg-card/60 rounded text-[10px]">⌘S</kbd> to save
            </span>
            <span v-if="hasChanges" class="flex items-center gap-1 text-amber-600">
              <Icon icon="hugeicons:pencil-edit-01" class="size-3" />
              Unsaved changes
            </span>
          </div>
          <div class="flex items-center gap-3">
            <span>{{ sections.reduce((acc, s) => acc + s.entries.length, 0) }} entries</span>
            <span>{{ sections.length }} sections</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Add Entry Modal -->
    <Teleport to="body">
      <div
        v-if="showAddModal"
        class="modal-host fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
        @click.self="showAddModal = false"
      >
        <div class="modal-panel w-full max-w-2xl mx-4 mb-4 sm:mb-0 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
          <!-- Header -->
          <div class="modal-header flex items-center justify-between px-5 py-4 border-b flex-shrink-0">
            <div class="flex items-center gap-2">
              <Icon icon="hugeicons:add-01" class="size-4 modal-text-muted" />
              <span class="text-[14px] font-semibold modal-text">New Config Entry</span>
            </div>
            <button
              @click="showAddModal = false"
              class="size-7 flex items-center justify-center rounded-xl modal-btn-ghost transition-colors"
            >
              <Icon icon="hugeicons:cancel-01" class="size-4 modal-text-muted" />
            </button>
          </div>

          <!-- Body: two-column layout -->
          <div class="flex flex-1 overflow-hidden min-h-0">
            <!-- Left: form -->
            <div class="flex-1 px-5 py-4 space-y-4 overflow-y-auto modal-border-r">
              <!-- Section -->
              <div class="space-y-1.5 relative">
                <label class="text-[11px] font-medium modal-text-muted uppercase tracking-wider">Section</label>
                <input
                  v-model="newEntrySection"
                  type="text"
                  placeholder="e.g. agent, channels_config.telegram"
                  class="modal-input w-full px-3 py-2 text-[13px] font-mono rounded-xl focus:outline-none"
                  @focus="sectionDropdownOpen = true"
                  @blur="onSectionBlur"
                  @input="sectionDropdownOpen = true"
                  autocomplete="off"
                />
                <!-- Custom dropdown -->
                <div
                  v-if="sectionDropdownOpen && sectionSuggestions.length"
                  class="modal-dropdown absolute left-0 right-0 top-full mt-1 z-10 rounded-xl overflow-hidden shadow-lg max-h-52 overflow-y-auto"
                >
                  <button
                    v-for="name in sectionSuggestions"
                    :key="name"
                    type="button"
                    @mousedown.prevent="selectSection(name)"
                    class="modal-dropdown-item w-full text-left px-3 py-2 text-[13px] font-mono"
                  >
                    {{ name }}
                  </button>
                </div>
              </div>

              <!-- Key -->
              <div class="space-y-1.5">
                <label class="text-[11px] font-medium modal-text-muted uppercase tracking-wider">Key</label>
                <input
                  v-model="newEntryKey"
                  type="text"
                  placeholder="e.g. max_tool_iterations"
                  autofocus
                  class="modal-input w-full px-3 py-2 text-[13px] font-mono rounded-xl focus:outline-none"
                />
                <!-- Selected field hint -->
                <div v-if="selectedSchemaField" class="flex flex-col gap-1 pt-1">
                  <p class="text-[12px] modal-text-muted leading-relaxed">{{ selectedSchemaField.description }}</p>
                  <div class="flex flex-wrap gap-1.5 pt-0.5">
                    <span v-if="selectedSchemaField.default" class="text-[11px] modal-text-muted">
                      Default: <code class="modal-code">{{ selectedSchemaField.default }}</code>
                    </span>
                    <span v-if="selectedSchemaField.options" class="text-[11px] modal-text-muted">
                      Options: <code class="modal-code">{{ selectedSchemaField.options.join(' | ') }}</code>
                    </span>
                  </div>
                </div>
              </div>

              <!-- Value -->
              <div class="space-y-1.5">
                <label class="text-[11px] font-medium modal-text-muted uppercase tracking-wider">Value</label>
                <!-- Enum select when options known -->
                <select
                  v-if="selectedSchemaField?.options"
                  v-model="newEntryValue"
                  class="modal-input w-full px-3 py-2 text-[13px] font-mono rounded-xl focus:outline-none"
                >
                  <option value="" disabled>Select an option...</option>
                  <option v-for="opt in selectedSchemaField.options" :key="opt" :value="opt">{{ opt }}</option>
                </select>
                <input
                  v-else
                  v-model="newEntryValue"
                  type="text"
                  :placeholder="selectedSchemaField?.example ? `e.g. ${selectedSchemaField.example}` : 'true, 42, or &quot;some text&quot;'"
                  @keydown.enter="addNewEntry"
                  class="modal-input w-full px-3 py-2 text-[13px] font-mono rounded-xl focus:outline-none"
                />
              </div>
            </div>

            <!-- Right: schema browser -->
            <div class="w-64 flex-shrink-0 flex flex-col overflow-hidden modal-sidebar">
              <div class="px-4 py-3 border-b modal-border-b flex-shrink-0">
                <p class="text-[11px] font-medium modal-text-muted uppercase tracking-wider">
                  Available keys
                  <span v-if="schemaFieldsForSection.length" class="ml-1 normal-case font-normal">for [{{ newEntrySection === 'General' ? 'root' : newEntrySection }}]</span>
                </p>
              </div>
              <div class="flex-1 overflow-y-auto py-1">
                <div v-if="schemaFieldsForSection.length === 0" class="px-4 py-6 text-center">
                  <p class="text-[12px] modal-text-muted">No schema info available for this section.</p>
                  <p class="text-[11px] modal-text-muted mt-1 opacity-60">You can still add custom keys.</p>
                </div>
                <button
                  v-for="field in schemaFieldsForSection"
                  :key="field.key"
                  @click="selectSchemaField(field)"
                  class="w-full text-left px-4 py-2.5 transition-colors modal-field-btn"
                  :class="newEntryKey === field.key ? 'modal-field-active' : ''"
                >
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="font-mono text-[12px] modal-text truncate">{{ field.key }}</span>
                    <span class="text-[10px] flex-shrink-0" :class="getTypeColor(field.type)">{{ field.type }}</span>
                  </div>
                  <p class="text-[11px] modal-text-muted leading-relaxed mt-0.5 truncate">{{ field.description }}</p>
                </button>
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div class="modal-header flex items-center justify-end gap-2 px-5 py-4 border-t flex-shrink-0">
            <button
              @click="showAddModal = false"
              class="px-4 py-1.5 text-[13px] modal-text-muted hover:modal-text modal-btn-ghost rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              @click="addNewEntry"
              :disabled="!newEntryKey.trim()"
              class="modal-btn-primary px-4 py-1.5 text-[13px] font-semibold rounded-xl disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              Add Entry
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
kbd {
  font-family: inherit;
}

/* Modal uses explicit CSS variables so it renders correctly in both
   light and dark mode regardless of Teleport placement outside .dark scope */
.modal-host {
  color-scheme: light dark;
}

.modal-panel {
  background-color: var(--card);
  border: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
}

.modal-header {
  border-color: color-mix(in srgb, var(--border) 40%, transparent);
}

.modal-border-r {
  border-right: 1px solid color-mix(in srgb, var(--border) 30%, transparent);
}

.modal-border-b {
  border-bottom-color: color-mix(in srgb, var(--border) 30%, transparent);
}

.modal-sidebar {
  background-color: color-mix(in srgb, var(--card) 60%, var(--background) 40%);
}

.modal-text {
  color: var(--foreground);
}

.modal-text-muted {
  color: var(--muted-foreground);
}

.modal-input {
  background-color: var(--background);
  border: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
  color: var(--foreground);
  transition: box-shadow 0.15s, border-color 0.15s;
}

.modal-input::placeholder {
  color: color-mix(in srgb, var(--muted-foreground) 40%, transparent);
}

.modal-input:focus {
  border-color: color-mix(in srgb, var(--primary) 50%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--primary) 30%, transparent);
}

.modal-code {
  font-family: ui-monospace, monospace;
  font-size: 0.85em;
  color: var(--foreground);
  opacity: 0.8;
}

.modal-btn-ghost {
  color: var(--muted-foreground);
}

.modal-btn-ghost:hover {
  background-color: color-mix(in srgb, var(--muted) 50%, transparent);
  color: var(--foreground);
}

.modal-field-btn {
  border-bottom: 1px solid color-mix(in srgb, var(--border) 20%, transparent);
}

.modal-field-btn:hover {
  background-color: color-mix(in srgb, var(--card) 80%, var(--muted) 20%);
}

.modal-field-active {
  background-color: color-mix(in srgb, var(--primary) 8%, transparent);
}

.modal-btn-primary {
  background-color: var(--foreground);
  color: var(--background);
}

.modal-btn-primary:hover {
  opacity: 0.9;
}

.modal-dropdown {
  background-color: var(--card);
  border: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
}

.modal-dropdown-item {
  color: var(--foreground);
  border-bottom: 1px solid color-mix(in srgb, var(--border) 15%, transparent);
}

.modal-dropdown-item:last-child {
  border-bottom: none;
}

.modal-dropdown-item:hover {
  background-color: color-mix(in srgb, var(--muted) 50%, transparent);
  color: var(--foreground);
}
</style>
