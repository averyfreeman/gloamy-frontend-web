<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { ToolCaseIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/vue'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import { useUIStateStore } from '@/stores/uiState'
import { useCoworkStore } from '@/stores/cowork'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ mobileOpen: boolean }>()
const emit = defineEmits<{ close: [] }>()

const route = useRoute()
const router = useRouter()
const uiStore = useUIStateStore()
const coworkStore = useCoworkStore()
const auth = useAuthStore()
const { state } = storeToRefs(uiStore)
const mobileCloseButton = ref<HTMLButtonElement | null>(null)
const isMobile = useMediaQuery('(max-width: 767px)')

onMounted(() => {
  coworkStore.fetchHistory()
})

type LeafNavItem = { icon?: string; hugeIcon?: object; label: string; to: string }
type GroupNavItem = { icon: string; label: string; children: LeafNavItem[] }

const isCollapsed = computed(() => !isMobile.value && state.value.leftSidebarCollapsed)

const navItems: Array<LeafNavItem | GroupNavItem> = [
  { icon: 'hugeicons:dashboard-square-01', label: 'Dashboard', to: '/' },
  { icon: 'hugeicons:chat-01', label: 'Chat', to: '/cowork' },
  { icon: 'hugeicons:workflow-square-01', label: 'Planner', to: '/planner' },
  { hugeIcon: ToolCaseIcon, label: 'Tools', to: '/tools' },
  { icon: 'hugeicons:task-01', label: 'Scheduled', to: '/scheduled' },
  { icon: 'hugeicons:analytics-01', label: 'Cost Tracking', to: '/cost-tracking' },
  {
    icon: 'hugeicons:activity-02',
    label: 'Diagnostics',
    children: [
      { icon: 'hugeicons:pulse-01', label: 'Logs', to: '/logs' },
      { icon: 'hugeicons:first-aid-kit', label: 'Doctor', to: '/doctor' },
    ],
  },
]

const settingsItems = computed<LeafNavItem[]>(() => [
  ...(auth.sharedSession ? [] : [
    { label: 'Connections', to: '/settings/connections' },
  ]),
  { label: 'Models', to: '/settings/models' },
  ...(auth.sharedSession ? [] : [
    { label: 'Agent', to: '/settings/agent' },
    { label: 'Memory', to: '/settings/memory' },
    { label: 'Gateway', to: '/settings/gateway' },
    { label: 'Configuration', to: '/configuration' },
  ]),
  { label: 'Preferences', to: '/settings' },
])

const visibleNavItems = computed<Array<LeafNavItem | GroupNavItem>>(() => [
  ...(auth.sharedSession ? navItems.filter(item => 'to' in item && (item.to === '/cowork' || item.to === '/planner')) : navItems),
  { icon: 'hugeicons:settings-02', label: 'Settings', children: settingsItems.value },
])

const openGroups = ref<Record<string, boolean>>({ Diagnostics: true })
watch(() => route.path, path => {
  if (path === '/settings' || path.startsWith('/settings/') || path === '/configuration')
    openGroups.value.Settings = true
}, { immediate: true })

const toggleGroup = (group: string) => {
  if (isCollapsed.value) {
    uiStore.setLeftSidebarCollapsed(false)
    openGroups.value[group] = true
    return
  }
  openGroups.value[group] = !openGroups.value[group]
}

const isGroupOpen = (group: string) => openGroups.value[group] ?? false

const isRouteActive = (path: string) => route.path === path

const isGroupActive = (children: LeafNavItem[]) => children.some((child) => isRouteActive(child.to))

const isGroupNavItem = (item: LeafNavItem | GroupNavItem): item is GroupNavItem => 'children' in item

const getNavItemKey = (item: LeafNavItem | GroupNavItem) => (isGroupNavItem(item) ? `group-${item.label}` : item.to)

const historyItems = computed(() => coworkStore.sessions)

function selectSession(sessionId?: string) {
  void router.push({ path: '/cowork', query: sessionId ? { thread: sessionId } : {} })
  if (isMobile.value) {
    emit('close')
  }
}

async function focusMobileCloseButton() {
  await nextTick()
  mobileCloseButton.value?.focus()
}

defineExpose({ focusMobileCloseButton })

</script>

<template>
  <aside
    id="app-navigation"
    v-motion
    :initial="{ opacity: 0, x: -20 }"
    :enter="{ opacity: 1, x: 0, transition: { duration: 300 } }"
    class="h-full flex flex-col bg-card transition-transform duration-200 ease-out select-none max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 md:relative md:translate-x-0 motion-reduce:transition-none"
    :class="[
      isCollapsed ? 'md:w-16 w-[min(85vw,280px)]' : 'md:w-[220px] w-[min(85vw,280px)]',
      props.mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
    ]"
    :aria-hidden="isMobile && !props.mobileOpen ? 'true' : undefined"
    :inert="isMobile && !props.mobileOpen"
    :role="isMobile && props.mobileOpen ? 'dialog' : undefined"
    :aria-modal="isMobile && props.mobileOpen ? 'true' : undefined"
    aria-label="Primary navigation"
  >
    <div class="px-4 h-14 shrink-0 flex items-center justify-between">
      <span v-if="!isCollapsed" class="text-[28px] leading-none font-semibold tracking-wide text-emerald-600 sidebar-brand">OWLY</span>
      <button
        ref="mobileCloseButton"
        type="button"
        class="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:hidden"
        aria-label="Close navigation menu"
        @click="emit('close')"
      >
        <Icon icon="hugeicons:cancel-01" class="size-5" aria-hidden="true" />
      </button>
    </div>

    <nav class="flex min-h-0 flex-col gap-0.5 overflow-y-auto px-2" aria-label="Main menu">
      <template v-for="(item, i) in visibleNavItems" :key="getNavItemKey(item)">
        <div
          v-if="isGroupNavItem(item)"
          v-motion
          :initial="{ opacity: 0, x: -10 }"
          :enter="{ opacity: 1, x: 0, transition: { delay: 50 + i * 30 } }"
          class="flex flex-col"
        >
          <button
            type="button"
            class="flex items-center gap-3 px-3 py-2 text-[13px] font-medium rounded-md transition-colors duration-150 w-full"
            :class="[
              isGroupActive(item.children)
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/25',
              isCollapsed ? 'justify-center !px-2' : '',
            ]"
            :aria-label="item.label"
            :aria-expanded="!isCollapsed && isGroupOpen(item.label)"
            :title="isCollapsed ? item.label : undefined"
            @click="toggleGroup(item.label)"
          >
            <Icon :icon="item.icon" class="size-[18px] shrink-0" />
            <span v-if="!isCollapsed">{{ item.label }}</span>
            <Icon
              v-if="!isCollapsed"
              icon="hugeicons:arrow-down-01"
              class="size-3 ml-auto transition-transform duration-200"
              :class="isGroupOpen(item.label) ? 'rotate-0' : '-rotate-90'"
            />
          </button>

          <div
            v-if="!isCollapsed && isGroupOpen(item.label)"
            v-motion
            :initial="{ opacity: 0, scaleY: 0.85 }"
            :enter="{ opacity: 1, scaleY: 1, transition: { duration: 260, easing: 'easeOut' } }"
            :leave="{ opacity: 0, scaleY: 0.85, transition: { duration: 200, easing: 'easeIn' } }"
            class="mt-0.5 flex flex-col gap-0.5 overflow-hidden origin-top"
          >
            <RouterLink
              v-for="child in item.children"
              :key="child.to"
              :to="child.to"
              @click="isMobile && emit('close')"
              class="flex items-center gap-2 pl-10 pr-3 py-1.5 text-[12px] font-medium rounded-md transition-colors duration-150"
              :class="[
                isRouteActive(child.to)
                  ? 'text-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/25',
              ]"
            >
              <Icon :icon="child.icon ?? 'hugeicons:circle'" class="size-4 shrink-0" />
              <span>{{ child.label }}</span>
            </RouterLink>
          </div>
        </div>

        <RouterLink
          v-else
          v-motion
          :initial="{ opacity: 0, x: -10 }"
          :enter="{ opacity: 1, x: 0, transition: { delay: 50 + i * 30 } }"
          :to="item.to"
          class="flex items-center gap-3 px-3 py-2 text-[13px] font-medium rounded-md transition-colors duration-150"
          :class="[
            isRouteActive(item.to)
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/25',
            isCollapsed ? 'justify-center !px-2' : '',
          ]"
          :title="isCollapsed ? item.label : undefined"
        >
          <HugeiconsIcon
            v-if="item.hugeIcon"
            :icon="item.hugeIcon"
            :size="18"
            color="currentColor"
            :stroke-width="1.5"
            class="shrink-0"
          />
          <Icon v-else :icon="item.icon ?? 'hugeicons:circle'" class="size-[18px] shrink-0" />
          <span v-if="!isCollapsed">{{ item.label }}</span>
        </RouterLink>
      </template>
    </nav>

    <div class="mt-8 flex flex-col px-2">
      <div
        v-if="!isCollapsed"
        v-motion
        :initial="{ opacity: 0 }"
        :enter="{ opacity: 1, transition: { delay: 300 } }"
        class="flex items-center justify-between px-3 mb-2"
      >
        <span class="text-[14px] font-medium text-muted-foreground/80">History</span>
        <button type="button" class="rounded p-1 hover:bg-muted/40" aria-label="New chat" @click="selectSession()">
          <Icon icon="hugeicons:add-01" class="size-4" aria-hidden="true" />
        </button>
      </div>

      <div class="flex flex-col gap-0.5">
        <button
          v-for="(item, i) in historyItems"
          :key="item.id"
          v-motion
          :initial="{ opacity: 0, x: -10 }"
          :enter="{ opacity: 1, x: 0, transition: { delay: 350 + i * 30 } }"
          class="flex items-center gap-3 px-3 py-2 text-[13px] font-medium rounded-md transition-colors duration-150 w-full"
          :class="[
            isCollapsed ? 'justify-center !px-2' : '',
            coworkStore.currentSessionId === item.id 
              ? 'text-foreground bg-muted/25' 
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/25'
          ]"
          :title="isCollapsed ? item.label : undefined"
          @click="selectSession(item.id)"
        >
          <Icon :icon="item.icon" class="size-4 shrink-0" />
          <span v-if="!isCollapsed" class="truncate">{{ item.label }}</span>
        </button>
      </div>
    </div>

  </aside>
</template>

<style scoped>
.sidebar-brand {
  font-family: 'Plumby', 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
</style>
