import { expect, test } from '@playwright/test'

test('shows the pairing screen when no token is stored', async ({ page }) => {
  await page.route('**/health', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ paired: false }),
  }))

  await page.goto('/')

  await expect(page).toHaveURL(/#\/authentication(?:\?.*)?$/)
  await expect(page.getByRole('heading', { name: 'Authentication' })).toBeVisible()
  await expect(page.getByText('Pairing code')).toBeVisible()
})

test('loads the authenticated application shell with daemon requests mocked', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })

  await page.route('**/health', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ paired: true }),
  }))

  await page.route('**/api/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    const body = pathname.endsWith('/status')
      ? {
          provider: 'test-provider',
          model: 'test-model',
          temperature: 0.2,
          uptime_seconds: 1,
          gateway_port: 42617,
          locale: 'en',
          memory_backend: 'markdown',
          paired: true,
          channels: {},
          health: { pid: 1, updated_at: '', uptime_seconds: 1, components: {} },
        }
      : pathname.endsWith('/cost')
        ? {
            session_cost_usd: 0,
            daily_cost_usd: 0,
            monthly_cost_usd: 0,
            total_tokens: 0,
            request_count: 0,
            by_model: {},
          }
        : { timeline: [] }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })

  await page.goto('/')

  await expect(page.getByText('Runtime Overview')).toBeVisible()
  await expect(page.getByText('Dashboard', { exact: true })).toBeVisible()
})

test('opens Models from the old bookmark and navigates Settings on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/integrations') {
      return route.fulfill({ json: { integrations: [{ id: 'openai-api', connected: true }] } })
    }
    if (path === '/api/status') {
      return route.fulfill({ json: { channels: { Telegram: true, Discord: true, IRC: false } } })
    }
    return route.fulfill({ json: {} })
  })

  await page.goto('/#/integrations')
  await expect(page).toHaveURL(/#\/settings\/models$/)
  await expect(page.getByRole('heading', { name: 'Models', exact: true })).toBeVisible()
  await expect(page.getByText('Key configured')).toBeVisible()
  await page.getByRole('button', { name: 'Toggle navigation sidebar' }).click()
  await expect(page.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('link', { name: 'Connections' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Connections', exact: true })).toBeVisible()
  await expect(page.getByText('Telegram')).toBeVisible()
  await expect(page.getByText('Discord')).toHaveCount(0)
})

test('opens one configuration section and searches across section names', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const config = 'default_provider = "openai"\n[memory]\nbackend = "sqlite"\n[gateway]\nport = 42617\n'
    return route.fulfill({ json: path === '/api/config' ? { format: 'toml', content: config } : {} })
  })

  await page.goto('/#/configuration')
  await expect(page.getByLabel('Configuration section')).toHaveValue('General')
  await expect(page.getByRole('heading', { name: 'memory', exact: true })).toHaveCount(0)
  await page.getByLabel('Search configuration').fill('memory')
  await expect(page.getByLabel('Configuration section')).toHaveValue('memory')
  await expect(page.getByRole('heading', { name: 'memory', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'gateway', exact: true })).toHaveCount(0)
  await page.getByLabel('Memory backend').selectOption('markdown')
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('link', { name: 'Models', exact: true }).click()
  await expect(page).toHaveURL(/#\/configuration$/)
  await expect(page.getByLabel('Memory backend')).toHaveValue('markdown')
})

test('saves Memory settings through PATCH and reloads after a revision conflict', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  let revision = 'first'
  let backend = 'sqlite'
  await page.route('**/api/**', (route) => {
    const request = route.request()
    if (new URL(request.url()).pathname !== '/api/settings/memory') {
      return route.fulfill({ json: [] })
    }
    if (request.method() === 'PATCH') {
      const value = request.postDataJSON() as { revision: string; backend: string }
      if (value.revision !== revision) return route.fulfill({ status: 409, json: { error: 'stale revision' } })
      backend = value.backend
      revision = 'saved'
    }
    return route.fulfill({
      json: {
        configured_backend: backend,
        running_backend: 'sqlite',
        backend_options: ['sqlite', 'markdown'],
        revision,
        restart_required: backend !== 'sqlite',
      },
    })
  })
  await page.goto('/#/settings/memory')
  await page.getByText('Memory backend settings', { exact: true }).click()
  await page.getByLabel('Stored backend').selectOption('markdown')
  revision = 'external'
  await page.getByRole('button', { name: 'Save backend' }).click()
  await expect(page.getByRole('alert')).toHaveText('Memory settings changed. Reload before saving again.')
  await page.getByRole('button', { name: 'Reload settings' }).click()
  await expect(page.getByLabel('Stored backend')).toHaveValue('sqlite')
  await page.getByLabel('Stored backend').selectOption('markdown')
  await page.getByRole('button', { name: 'Save backend' }).click()
  await expect(page.getByText('Restart the daemon to apply the stored backend.')).toBeVisible()
})

test('previews shared macOS skills inside a domain profile', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  const profile = { id: 'finance', name: 'Finance', platform: 'any' }
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/profiles') return route.fulfill({ json: { profiles: [profile] } })
    if (path === '/api/profiles/finance') {
      return route.fulfill({ json: {
        ...profile,
        catalog_revision: 'reviewed-catalog',
        host_supported: true,
        ready: true,
        inventory_count: 4,
        skills: [
          { id: 'finance/financial-analyst', status: 'ready', guidance: 'Reconcile actuals to plan.' },
          { id: 'macos/automating-calendar', status: 'ready' },
          { id: 'macos/automating-notes', status: 'missing' },
        ],
      } })
    }
    return route.fulfill({ json: {} })
  })

  await page.goto('/#/settings/agent')
  await page.getByText('Skill profiles', { exact: true }).click()
  await page.getByRole('button', { name: 'Preview Finance' }).click()
  await expect(page.getByRole('region', { name: 'Profile preview' })).toBeVisible()
  await expect(page.getByText('Matches catalog')).toBeVisible()
  await expect(page.getByText('Missing', { exact: true })).toBeVisible()
  await expect(page.getByText('Reconcile actuals to plan.')).toBeVisible()
})

test('starts a new domain conversation using the daemon-assigned thread', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  const profile = { id: 'strategy-operations', name: 'Strategy Operations', platform: 'any' }
  const thread = 'profiled-1d9a5cae-bb08-40fe-8449-d13cca74874b'
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/profiles') return route.fulfill({ json: { profiles: [profile] } })
    if (path === '/api/profiles/strategy-operations/conversations') {
      expect(request.method()).toBe('POST')
      return route.fulfill({ status: 201, json: { thread_id: thread } })
    }
    if (path === '/api/profiles/strategy-operations') {
      return route.fulfill({ json: {
        ...profile, catalog_revision: 'reviewed-catalog', host_supported: true, ready: true,
        skills: [{ id: 'business-growth/competitive-teardown', status: 'ready', guidance: 'Compare offers.' }],
      } })
    }
    if (path === `/api/session/${thread}`) {
      return route.fulfill({ json: {
        thread_id: thread, messages: [],
        skill_profile: { id: profile.id, name: profile.name, catalog_revision: 'reviewed-catalog' },
      } })
    }
    return route.fulfill({ json: { history: [], messages: [] } })
  })
  await page.goto('/#/settings/agent')
  await page.getByText('Skill profiles', { exact: true }).click()
  await page.getByRole('button', { name: 'Preview Strategy Operations' }).click()
  await page.getByRole('button', { name: 'Start new conversation with Strategy Operations' }).click()
  await expect(page).toHaveURL(new RegExp(`thread=${thread}$`))
  await expect(page.getByText('Skill profile: Strategy Operations')).toBeVisible()
})

test('the selectable profile list has nine domains and omits Office Assistant', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  const profiles = [
    ['strategy-operations', 'Strategy Operations'], ['finance', 'Finance'],
    ['people-productivity', 'People Productivity'], ['product-delivery', 'Product Delivery'],
    ['engineering-analytics', 'Engineering Analytics'], ['research-industry', 'Research Industry'],
    ['marketing-sales', 'Marketing Sales'], ['legal-quality', 'Legal Quality'],
    ['documents-presentation', 'Documents Presentation'],
  ].map(([id, name]) => ({ id, name, platform: 'any' }))
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/profiles') return route.fulfill({ json: { profiles } })
    return route.fulfill({ json: {} })
  })

  await page.goto('/#/settings/agent')
  await page.getByText('Skill profiles', { exact: true }).click()
  for (const profile of profiles) {
    await expect(page.getByRole('button', { name: `Preview ${profile.name}` })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: /Office Assistant/ })).toHaveCount(0)
})

test('shows a portable profile example and reviewed skill guidance', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gloamy:auth.json', JSON.stringify({ token: 'test-token' }))
  })
  await page.route('**/health', route => route.fulfill({ json: { paired: true } }))
  const profile = { id: 'finance', name: 'Finance', platform: 'any' }
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/profiles') return route.fulfill({ json: { profiles: [profile] } })
    if (path === '/api/profiles/finance') {
      return route.fulfill({ json: {
        ...profile,
        catalog_revision: 'reviewed-catalog',
        host_supported: true,
        ready: true,
        domains: ['finance'],
        inventory_count: 4,
        example: 'Draft a budget variance report.',
        skills: [
          { id: 'finance/financial-analyst', status: 'ready', guidance: 'Reconcile budget and actuals.' },
          { id: 'finance/saas-metrics-coach', status: 'ready', guidance: 'Reconcile the recurring revenue bridge.' },
        ],
      } })
    }
    return route.fulfill({ json: {} })
  })
  await page.goto('/#/settings/agent')
  await page.getByText('Skill profiles', { exact: true }).click()
  await page.getByRole('button', { name: 'Preview Finance' }).click()
  await expect(page.getByText('2 reviewed skills available; 4 source skills indexed across these domains.')).toBeVisible()
  await expect(page.getByText('Example: Draft a budget variance report.')).toBeVisible()
  await expect(page.getByText('Reconcile budget and actuals.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start new conversation with Finance' })).toBeVisible()
})
