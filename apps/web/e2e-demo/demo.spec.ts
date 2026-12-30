import { expect, test } from '@playwright/test'
import { TASK_TYPES } from '../src/lib/task-types'

const READ_ONLY = 'デモ環境のため、変更は保存できません'

test('ログインせずに開くと、デモであることを示して Task を表示する', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveURL(/\/inbox$/)
  await expect(page.getByText('デモ環境です。', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'サインアウト' })).toHaveCount(0)
})

test('Task のすべての種別に、1 件以上のデータがある', async ({ request }) => {
  const res = await request.get('/api/tasks')
  expect(res.status()).toBe(200)

  const { counts } = (await res.json()) as { counts: Record<string, number> }
  expect(TASK_TYPES.filter((type) => !counts[type])).toEqual([])
})

const PAGES = [
  { path: '/inbox/leaks/demo-leak-unregistered', text: 'config/settings.py', exact: false },
  { path: '/inventory', text: 'STRIPE_SECRET_KEY' },
  { path: '/inventory/credentials/demo-cred-stripe-live', text: 'Stripe 本番キー' },
  { path: '/inventory/demo-loc-gh-stripe', text: 'STRIPE_SECRET_KEY' },
  { path: '/notes', text: '決済システム' },
  { path: '/notes/demo-note-payment', text: '注文の決済と返金に使う。', exact: false },
  { path: '/teams', text: 'プラットフォーム' },
  { path: '/teams/demo-team-platform', text: '佐藤 葵' },
  { path: '/users', text: '鈴木 蓮' },
  { path: '/integrations', text: 'AWS（本番）' },
  { path: '/integrations/demo-int-github', text: '設定済み', exact: false },
  { path: '/integrations/demo-int-cloudflare/scan-logs', text: '失敗' },
  { path: '/settings/services', text: 'Stripe' },
  { path: '/settings/organization', text: 'example.com' },
]

for (const { path, text, exact = true } of PAGES) {
  test(`${path} をログインなしで表示できる`, async ({ page }) => {
    const serverErrors: string[] = []
    page.on('response', (res) => {
      // Slack につながないデモでは、チャンネルの候補だけが 503 になる
      if (res.status() >= 500 && !/slack-(channel-options|notification\/channels)/.test(res.url())) {
        serverErrors.push(`${res.status()} ${res.url()}`)
      }
    })

    await page.goto(path)

    await expect(page.getByRole('main').getByText(text, { exact }).first()).toBeVisible()
    expect(serverErrors).toEqual([])
  })
}

test('ダイアログから追加しようとすると、保存できない理由を表示する', async ({ page }) => {
  await page.goto('/teams')
  await page.getByRole('button', { name: 'チームを作成' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('チーム名').fill('新しいチーム')

  const alertMessage = page.waitForEvent('dialog').then(async (alert) => {
    const message = alert.message()
    await alert.accept()
    return message
  })
  await dialog.getByRole('button', { name: '作成' }).click()

  expect(await alertMessage).toBe(READ_ONLY)
})

test('スキャンを始めようとすると、保存できない理由を表示する', async ({ page }) => {
  await page.goto('/integrations/demo-int-github')
  await page.getByRole('button', { name: 'スキャン実行' }).click()

  await expect(page.getByText(READ_ONLY)).toBeVisible()
})

test('変更する API は、どれも 403 で拒否する', async ({ request }) => {
  const responses = await Promise.all([
    request.post('/api/teams', { data: { name: 'x' } }),
    request.patch('/api/users/demo-user-sato', { data: { role: 'member' } }),
    request.delete('/api/notes/demo-note-payment'),
    request.put('/api/settings/slack-notification', { data: { channelId: null } }),
    request.post('/api/cli/auth/exchange', { data: {} }),
    // API トークンのヘッダーを付けても、入口の判定は変わらない
    request.post('/api/teams', { data: { name: 'x' }, headers: { Authorization: `Bearer seiton_pat_${'a'.repeat(43)}` } }),
  ])

  expect(responses.map((res) => res.status())).toEqual(responses.map(() => 403))
})

test('ログインの API とログイン画面は使えない', async ({ page, request }) => {
  expect((await request.get('/api/auth/providers')).status()).toBe(404)

  await page.goto('/login')
  await expect(page).toHaveURL(/\/inbox$/)
})

test('幅 375px でも横にはみ出さない', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/inbox')
  await expect(page.getByText('デモ環境です。', { exact: false })).toBeVisible()

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('Chrome 拡張用の API からも変更できない', async ({ request }) => {
  const res = await request.post('/api/extension/sync/apply', {
    headers: {
      'x-seiton-client': 'extension',
      // @seiton/shared の DEFAULT_EXTENSION_ID
      Origin: 'chrome-extension://ooekohaokclpmkoofgilidblkdekfceb',
    },
    data: {},
  })

  expect(res.status()).toBe(403)
  expect(await res.json()).toMatchObject({ code: 'DEMO_READ_ONLY' })
})
