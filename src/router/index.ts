import { createRouter, createWebHashHistory } from 'vue-router'
import AuthenticationPage from '@/pages/authentication.vue'
import ConfigurationPage from '@/pages/configuration.vue'
import CoworkPage from '@/pages/cowork.vue'
import HistoryPage from '@/pages/history.vue'
import PlannerPage from '@/pages/planner.vue'
import ScheduledPage from '../pages/scheduled.vue'
import DashboardPage from '@/pages/dashboard.vue'
import DoctorPage from '@/pages/doctor.vue'
import ModelsSettings from '@/pages/settings-models.vue'
import ConnectionsSettings from '@/pages/settings-connections.vue'
import RuntimeSettings from '@/pages/settings-runtime.vue'
import LogsPage from '@/pages/logs.vue'
import CostTrackingPage from '@/pages/cost-tracking.vue'
import MemoryPage from '@/pages/memory.vue'
import SettingsPage from '@/pages/settings.vue'
import ToolsPage from '@/pages/tools.vue'
import { useAuthStore } from '@/stores/auth'

const routes = [
  {
    path: '/',
    name: 'dashboard',
    component: DashboardPage,
    meta: {
      title: 'Dashboard',
      description: 'Monitor your agent runtime at a glance.',
    },
  },
  {
    path: '/cowork',
    name: 'cowork',
    component: CoworkPage,
    meta: {
      title: 'Chat',
      description: 'Chat with the desktop agent from a dedicated workspace.',
    },
  },
  {
    path: '/history',
    name: 'history',
    component: HistoryPage,
    meta: {
      title: 'History',
      description: 'Browse, search, and copy excerpts from past conversations.',
      shared: true,
    },
  },
  {
    path: '/planner',
    name: 'planner',
    component: PlannerPage,
    meta: {
      title: 'Planner',
      description: 'Organize complex multi-step goals with automatic routing, chaining, and delivery summaries.',
      shared: true,
    },
  },
  {
    path: '/tools',
    name: 'tools',
    component: ToolsPage,
    meta: {
      title: 'Tools',
      description: 'Configure and inspect available tools.',
    },
  },
  {
    path: '/scheduled',
    name: 'scheduled',
    component: ScheduledPage,
    meta: {
      title: 'Scheduled',
      description: 'Manage scheduled automations and routines.',
    },
  },
  { path: '/memory', redirect: '/settings/memory' },
  {
    path: '/settings/memory',
    name: 'settings-memory',
    component: MemoryPage,
    meta: { title: 'Memory', description: 'Inspect conversation memory.' },
  },
  {
    path: '/settings/connections',
    name: 'settings-connections',
    component: ConnectionsSettings,
    meta: { title: 'Connections', description: 'Review channel configuration.' },
  },
  {
    path: '/settings/agent',
    name: 'settings-agent',
    component: RuntimeSettings,
    props: { section: 'agent' },
    meta: { title: 'Agent' },
  },
  {
    path: '/settings/gateway',
    name: 'settings-gateway',
    component: RuntimeSettings,
    props: { section: 'gateway' },
    meta: { title: 'Gateway' },
  },
  {
    path: '/settings/providers',
    alias: '/settings/models',
    name: 'settings-models',
    component: ModelsSettings,
    meta: { title: 'Providers', description: 'Manage inference provider credentials.', shared: true },
  },
  {
    path: '/configuration',
    name: 'configuration',
    component: ConfigurationPage,
    meta: {
      title: 'Configuration',
      description: 'Review runtime configuration and overrides.',
    },
  },
  {
    path: '/cost-tracking',
    name: 'cost-tracking',
    component: CostTrackingPage,
    meta: {
      title: 'Cost Tracking',
      description: 'Track token spend and model pricing per provider.',
    },
  },
  {
    path: '/logs',
    name: 'logs',
    component: LogsPage,
    meta: {
      title: 'Logs',
      description: 'System logs and debugging.',
    },
  },
  {
    path: '/doctor',
    name: 'doctor',
    component: DoctorPage,
    meta: {
      title: 'Doctor',
      description: 'Run diagnostics to catch misconfiguration.',
    },
  },
  {
    path: '/authentication',
    name: 'authentication',
    component: AuthenticationPage,
    meta: {
      title: 'Authentication & Pairing',
      description: 'Pair new clients and manage credentials.',
    },
  },
  {
    path: '/settings',
    name: 'settings',
    component: SettingsPage,
    meta: {
      title: 'Settings & Theme',
      description: 'Adjust appearance and global preferences.',
    },
  },
]

const router = createRouter({
  // Hash history keeps the bundle servable from any static host with no
  // rewrite rules, and its routes can never collide with the daemon's
  // same-origin API paths. Switch to createWebHistory() for clean URLs, which
  // also requires an SPA fallback on whatever serves dist/.
  history: createWebHashHistory(),
  routes,
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (!auth.isLoaded)
    await auth.load()

  const isAuthRoute = to.path === '/authentication'

  if (!auth.isAuthenticated && !isAuthRoute) {
    return { path: '/authentication', query: { redirect: to.fullPath } }
  }

  if (auth.sharedSession && !isAuthRoute && to.path !== '/cowork' && to.path !== '/settings' && !to.meta.shared) {
    return { path: '/cowork' }
  }

  if (auth.isAuthenticated && isAuthRoute) {
    // Allow authenticated users to visit the auth page (e.g. to logout or change token)
    return true
  }

  return true
})

export default router
