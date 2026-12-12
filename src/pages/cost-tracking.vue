<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, onMounted, ref } from 'vue'
import CodexUsagePanel from '@/components/providers/CodexUsagePanel.vue'
import { useAuthStore } from '@/stores/auth'
import type {
  CostConfigSummary,
  CostSummary,
  ModelCatalogEntry,
  ModelPricingOverride,
  ModelsPricingResponse,
  TokenTimelinePoint,
} from '@/lib/types'

const auth = useAuthStore()

const loading = ref(true)
const reloadingCatalog = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const searchQuery = ref('')
const selectedProvider = ref('all')

const cost = ref<CostSummary | null>(null)
const timeline = ref<TokenTimelinePoint[]>([])
const costConfig = ref<CostConfigSummary | null>(null)
const overrides = ref<Record<string, ModelPricingOverride>>({})
const catalogModels = ref<ModelCatalogEntry[]>([])

function formatUsd(value: number, decimals = 4): string {
  return `$${value.toFixed(decimals)}`
}

function formatPricePerMillion(value: number | null): string {
  if (value === null || !Number.isFinite(value))
    return '—'
  return `$${value.toFixed(2)}`
}

function usagePercent(current: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0)
    return 0
  return Math.min(100, Math.round((current / limit) * 100))
}

function barClass(percent: number): string {
  const warnAt = costConfig.value?.warn_at_percent ?? 80
  if (percent >= 100)
    return 'bg-destructive'
  if (percent >= warnAt)
    return 'bg-amber-500'
  return 'bg-emerald-500'
}

const byModelList = computed(() => {
  if (!cost.value)
    return []
  return Object.values(cost.value.by_model).sort((a, b) => b.cost_usd - a.cost_usd)
})

const recentTimeline = computed(() => timeline.value.slice(-14))

const maxTimelineTokens = computed(() => {
  const max = Math.max(...recentTimeline.value.map(point => point.tokens), 0)
  return max > 0 ? max : 1
})

const providers = computed(() => {
  const set = new Set<string>(catalogModels.value.map(m => m.provider))
  return ['all', ...Array.from(set).sort()]
})

const overrideEntries = computed(() =>
  Object.entries(overrides.value).sort(([a], [b]) => a.localeCompare(b)),
)

const filteredModels = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return catalogModels.value.filter((entry) => {
    if (selectedProvider.value !== 'all' && entry.provider !== selectedProvider.value)
      return false
    if (!query)
      return true
    return (
      entry.id.toLowerCase().includes(query)
      || entry.name.toLowerCase().includes(query)
      || entry.provider.toLowerCase().includes(query)
      || entry.aliases.some(alias => alias.toLowerCase().includes(query))
    )
  })
})

function findOverrideForModel(entry: ModelCatalogEntry): ModelPricingOverride | null {
  return (
    overrides.value[`${entry.provider}/${entry.id}`]
    ?? overrides.value[entry.id]
    ?? null
  )
}

function formatDayLabel(tsMs: number): string {
  const date = new Date(tsMs)
  if (Number.isNaN(date.getTime()))
    return ''
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

async function fetchCostData() {
  loading.value = true
  error.value = null
  try {
    const [costRes, timelineRes, pricingRes] = await Promise.all([
      auth.fetchWithAuth<{ cost?: CostSummary }>('/api/cost'),
      auth.fetchWithAuth<{ timeline?: TokenTimelinePoint[] }>('/api/cost/timeline'),
      auth.fetchWithAuth<ModelsPricingResponse>('/api/models/pricing'),
    ])
    cost.value = costRes.cost ?? null
    timeline.value = Array.isArray(timelineRes.timeline) ? timelineRes.timeline : []
    costConfig.value = pricingRes.cost_config ?? null
    overrides.value = pricingRes.overrides ?? {}
    catalogModels.value = Array.isArray(pricingRes.models) ? pricingRes.models : []
  }
  catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load cost tracking and pricing data'
  }
  finally {
    loading.value = false
  }
}

async function reloadCatalog() {
  reloadingCatalog.value = true
  error.value = null
  notice.value = null
  try {
    await auth.fetchWithAuth('/api/models/catalog/reload', { method: 'POST' })
    await fetchCostData()
    notice.value = 'Model pricing catalog reloaded.'
    setTimeout(() => {
      notice.value = null
    }, 3000)
  }
  catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to reload model catalog'
  }
  finally {
    reloadingCatalog.value = false
  }
}

onMounted(() => {
  fetchCostData()
})
</script>

<template>
  <div class="h-full overflow-y-auto px-6 py-6 bg-background text-[14px]">
    <div class="max-w-6xl mx-auto space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-lg font-semibold text-foreground">Cost Tracking & Model Pricing</h1>
          <p class="text-[13px] text-muted-foreground mt-0.5">
            Monitor token spend against daily/monthly budgets and inspect verified catalog pricing.
          </p>
        </div>

        <div class="flex items-center gap-2">
          <button
            class="px-3.5 py-2 text-[12px] font-medium rounded-xl border border-border/50 bg-card/50 hover:bg-card text-foreground transition-colors flex items-center gap-1.5"
            :disabled="loading"
            @click="fetchCostData"
          >
            <Icon icon="hugeicons:refresh" class="size-3.5" :class="{ 'animate-spin': loading }" />
            Refresh
          </button>
          <button
            class="px-3.5 py-2 text-[12px] font-medium rounded-xl bg-foreground text-background hover:opacity-90 transition-opacity flex items-center gap-1.5 disabled:opacity-50"
            :disabled="reloadingCatalog"
            @click="reloadCatalog"
          >
            <Icon icon="hugeicons:reload" class="size-3.5" :class="{ 'animate-spin': reloadingCatalog }" />
            {{ reloadingCatalog ? 'Reloading...' : 'Reload Catalog' }}
          </button>
        </div>
      </div>

      <div v-if="error" class="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
        {{ error }}
      </div>
      <div v-if="notice" class="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-[13px] text-emerald-600 dark:text-emerald-400">
        {{ notice }}
      </div>

      <CodexUsagePanel />

      <div v-if="loading && !cost" class="flex items-center justify-center py-16">
        <Icon icon="hugeicons:loading-03" class="size-6 animate-spin text-muted-foreground" />
      </div>

      <template v-else>
        <!-- Summary KPI Cards -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="rounded-2xl border border-border/40 bg-card/40 p-4">
            <span class="text-[12px] text-muted-foreground">Session Spend</span>
            <p class="text-2xl font-semibold text-foreground mt-1 font-mono">
              {{ formatUsd(cost?.session_cost_usd ?? 0) }}
            </p>
            <p class="text-[11px] text-muted-foreground mt-2">
              {{ (cost?.request_count ?? 0).toLocaleString() }} monthly requests
            </p>
          </div>

          <div class="rounded-2xl border border-border/40 bg-card/40 p-4">
            <div class="flex items-center justify-between text-[12px] text-muted-foreground">
              <span>Daily Spend</span>
              <span v-if="costConfig" class="font-mono">/ {{ formatUsd(costConfig.daily_limit_usd, 2) }}</span>
            </div>
            <p class="text-2xl font-semibold text-foreground mt-1 font-mono">
              {{ formatUsd(cost?.daily_cost_usd ?? 0) }}
            </p>
            <div v-if="costConfig" class="mt-2.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                class="h-full transition-all"
                :class="barClass(usagePercent(cost?.daily_cost_usd ?? 0, costConfig.daily_limit_usd))"
                :style="{ width: `${usagePercent(cost?.daily_cost_usd ?? 0, costConfig.daily_limit_usd)}%` }"
              />
            </div>
          </div>

          <div class="rounded-2xl border border-border/40 bg-card/40 p-4">
            <div class="flex items-center justify-between text-[12px] text-muted-foreground">
              <span>Monthly Spend</span>
              <span v-if="costConfig" class="font-mono">/ {{ formatUsd(costConfig.monthly_limit_usd, 2) }}</span>
            </div>
            <p class="text-2xl font-semibold text-foreground mt-1 font-mono">
              {{ formatUsd(cost?.monthly_cost_usd ?? 0) }}
            </p>
            <div v-if="costConfig" class="mt-2.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                class="h-full transition-all"
                :class="barClass(usagePercent(cost?.monthly_cost_usd ?? 0, costConfig.monthly_limit_usd))"
                :style="{ width: `${usagePercent(cost?.monthly_cost_usd ?? 0, costConfig.monthly_limit_usd)}%` }"
              />
            </div>
          </div>

          <div class="rounded-2xl border border-border/40 bg-card/40 p-4">
            <span class="text-[12px] text-muted-foreground">Monthly Tokens</span>
            <p class="text-2xl font-semibold text-foreground mt-1 font-mono">
              {{ (cost?.total_tokens ?? 0).toLocaleString() }}
            </p>
            <p class="text-[11px] text-muted-foreground mt-2">
              Budget enforcement: {{ costConfig?.enabled ? 'Active' : 'Disabled' }}
            </p>
          </div>
        </div>

        <!-- Timeline & Model Spend Breakdown -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="rounded-2xl border border-border/40 bg-card/40 p-5 space-y-4">
            <div class="flex items-center justify-between">
              <h2 class="text-[14px] font-semibold text-foreground">Daily Token Trend (Last 14 Days)</h2>
              <span class="text-[12px] text-muted-foreground font-mono">UTC</span>
            </div>

            <div v-if="recentTimeline.length === 0" class="py-8 text-center text-[13px] text-muted-foreground">
              No token usage recorded yet.
            </div>
            <div v-else class="flex items-end gap-2 h-36 pt-4">
              <div
                v-for="point in recentTimeline"
                :key="point.ts_ms"
                class="flex-1 flex flex-col items-center gap-1.5 min-w-0"
                :title="`${formatDayLabel(point.ts_ms)}: ${point.tokens.toLocaleString()} tokens`"
              >
                <div class="w-full flex-1 flex items-end">
                  <div
                    class="w-full rounded-t bg-emerald-500/80 hover:bg-emerald-500 transition-colors min-h-[4px]"
                    :style="{ height: `${Math.max(4, Math.round((point.tokens / maxTimelineTokens) * 100))}%` }"
                  />
                </div>
                <span class="text-[10px] text-muted-foreground truncate w-full text-center">
                  {{ formatDayLabel(point.ts_ms) }}
                </span>
              </div>
            </div>
          </div>

          <div class="rounded-2xl border border-border/40 bg-card/40 p-5 space-y-4">
            <h2 class="text-[14px] font-semibold text-foreground">Session Spend by Model</h2>

            <div v-if="byModelList.length === 0" class="py-8 text-center text-[13px] text-muted-foreground">
              No model usage recorded in this daemon session.
            </div>
            <div v-else class="overflow-x-auto">
              <table class="w-full text-left text-[13px]">
                <thead class="text-[11px] uppercase text-muted-foreground border-b border-border/40">
                  <tr>
                    <th class="pb-2 font-medium">Model</th>
                    <th class="pb-2 font-medium text-right">Requests</th>
                    <th class="pb-2 font-medium text-right">Tokens</th>
                    <th class="pb-2 font-medium text-right">Cost</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border/30">
                  <tr v-for="item in byModelList" :key="item.model">
                    <td class="py-2 font-mono text-[12px] text-foreground">{{ item.model }}</td>
                    <td class="py-2 text-right font-mono text-muted-foreground">{{ item.request_count }}</td>
                    <td class="py-2 text-right font-mono text-muted-foreground">{{ item.total_tokens.toLocaleString() }}</td>
                    <td class="py-2 text-right font-mono text-foreground">{{ formatUsd(item.cost_usd) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- Configured Price Overrides -->
        <div v-if="overrideEntries.length > 0" class="rounded-2xl border border-border/40 bg-card/40 p-5 space-y-3">
          <h2 class="text-[14px] font-semibold text-foreground">Custom Pricing Overrides (config.toml)</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-[13px]">
              <thead class="text-[11px] uppercase text-muted-foreground border-b border-border/40">
                <tr>
                  <th class="pb-2 font-medium">Model Key</th>
                  <th class="pb-2 font-medium text-right">Input / 1M</th>
                  <th class="pb-2 font-medium text-right">Output / 1M</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border/30">
                <tr v-for="[key, price] in overrideEntries" :key="key">
                  <td class="py-2 font-mono text-[12px] text-foreground">{{ key }}</td>
                  <td class="py-2 text-right font-mono">{{ formatPricePerMillion(price.input) }}</td>
                  <td class="py-2 text-right font-mono">{{ formatPricePerMillion(price.output) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Curated Model Pricing Catalog -->
        <div class="rounded-2xl border border-border/40 bg-card/40 p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-[14px] font-semibold text-foreground">Model Pricing Catalog</h2>
              <p class="text-[12px] text-muted-foreground">
                Verified provider rates (USD per 1M tokens) loaded from <code class="font-mono">model-catalog.toml</code>.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <input
                v-model="searchQuery"
                type="text"
                placeholder="Filter models..."
                class="w-48 px-3 py-1.5 text-[12px] bg-background border border-border/50 rounded-xl focus:outline-none focus:border-primary/50"
              >
              <select
                v-model="selectedProvider"
                class="px-3 py-1.5 text-[12px] bg-background border border-border/50 rounded-xl focus:outline-none focus:border-primary/50"
              >
                <option v-for="provider in providers" :key="provider" :value="provider">
                  {{ provider === 'all' ? 'All providers' : provider }}
                </option>
              </select>
            </div>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left text-[13px]">
              <thead class="text-[11px] uppercase text-muted-foreground border-b border-border/40">
                <tr>
                  <th class="pb-2 font-medium">Provider</th>
                  <th class="pb-2 font-medium">Model</th>
                  <th class="pb-2 font-medium text-right">Input / 1M</th>
                  <th class="pb-2 font-medium text-right">Output / 1M</th>
                  <th class="pb-2 font-medium text-right">Verified</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border/30">
                <tr v-for="entry in filteredModels" :key="`${entry.provider}:${entry.id}`">
                  <td class="py-2.5 font-mono text-[12px] text-muted-foreground">{{ entry.provider }}</td>
                  <td class="py-2.5">
                    <div class="flex items-center gap-2">
                      <span class="font-medium text-foreground">{{ entry.name }}</span>
                      <span
                        v-if="entry.recommended"
                        class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                      >
                        Recommended
                      </span>
                      <span
                        v-if="findOverrideForModel(entry)"
                        class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-500/10 text-amber-600 border border-amber-500/20"
                      >
                        Overridden
                      </span>
                    </div>
                    <div class="font-mono text-[11px] text-muted-foreground">
                      {{ entry.id }}
                      <span v-if="entry.aliases.length > 0">
                        · aliases: {{ entry.aliases.join(', ') }}
                      </span>
                    </div>
                  </td>
                  <td class="py-2.5 text-right font-mono text-foreground">
                    {{ formatPricePerMillion(findOverrideForModel(entry)?.input ?? entry.input_price_per_million) }}
                  </td>
                  <td class="py-2.5 text-right font-mono text-foreground">
                    {{ formatPricePerMillion(findOverrideForModel(entry)?.output ?? entry.output_price_per_million) }}
                  </td>
                  <td class="py-2.5 text-right font-mono text-[12px] text-muted-foreground">
                    {{ entry.verified }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
