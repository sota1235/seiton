import { expect, request as playwrightRequest, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_BASE_URL } from './env'
import { createServiceFixture, uniqueName } from './helpers'

/** セッション Cookie を持たず、API トークンだけで呼び出すクライアント（CLI と同じ条件） */
function tokenClient(token: string) {
  return playwrightRequest.newContext({
    baseURL: E2E_BASE_URL,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  })
}

test.describe('API トークン', () => {
  // 途中で失敗しても有効なトークンを残さない（残ると 1 人 10 個の上限に達し、以後の発行が失敗する）
  let tokenName: string

  test.beforeEach(() => {
    tokenName = uniqueName('token')
  })

  test.afterEach(async ({ request }) => {
    const res = await request.get('/api/settings/api-tokens')
    const { tokens } = (await res.json()) as { tokens: { id: string; name: string }[] }
    for (const token of tokens.filter((t) => t.name === tokenName)) {
      await request.delete(`/api/settings/api-tokens/${token.id}`)
    }
  })

  test('画面で発行したトークンで API を呼び出せ、失効すると使えなくなる', async ({ page }) => {
    const name = tokenName
    await page.goto('/settings/api-tokens')
    const section = page.getByTestId('api-tokens-section')

    await section.getByRole('button', { name: 'トークンを発行' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名前').fill(name)
    await dialog.getByRole('button', { name: '発行する' }).click()

    const valueLocator = dialog.getByTestId('api-token-value')
    await expect(valueLocator).toHaveText(/^seiton_pat_[\w-]{43}$/)
    const value = await valueLocator.innerText()
    await dialog.getByRole('button', { name: '完了' }).click()

    const row = section.getByTestId('api-token-row').filter({ hasText: name })
    await expect(row).toContainText('有効')
    await expect(row).toContainText('読み取りのみ')
    await expect(page.getByText(value)).toHaveCount(0)

    const client = await tokenClient(value)
    const me = await client.get('/api/me')
    expect(me.status()).toBe(200)
    expect(await me.json()).toMatchObject({
      user: { id: E2E_ADMIN_USER.id },
      authMethod: 'token',
      token: { name, scope: 'read' },
    })

    const write = await client.post('/api/notes', { data: { title: uniqueName('Note') } })
    expect(write.status()).toBe(403)
    expect(await write.json()).toMatchObject({ code: 'TOKEN_SCOPE' })

    await row.getByRole('button', { name: `${name} を失効する` }).click()
    await page.getByRole('dialog').getByRole('button', { name: '失効する' }).click()
    await expect(row).toContainText('失効済み')

    const revoked = await client.get('/api/me')
    expect(revoked.status()).toBe(401)
    expect(await revoked.json()).toMatchObject({ code: 'TOKEN_REVOKED' })
    await client.dispose()
  })

  test('トークンで登録した Credential の変更履歴に、トークンの名前が表示される', async ({ page, request }) => {
    const name = tokenName
    const fixture = await createServiceFixture(request)
    const created = await request.post('/api/settings/api-tokens', {
      data: { name, scope: 'write', expiresInDays: 30 },
    })
    expect(created.status()).toBe(201)
    const { value } = await created.json()

    const client = await tokenClient(value)
    const res = await client.post('/api/inventory/credentials', {
      data: { serviceId: fixture.serviceId, keyTypeId: fixture.keyTypeId, identifierHint: 'ab12' },
    })
    expect(res.status(), await res.text()).toBe(201)
    const { credential } = await res.json()

    // トークンで新しいトークンは発行できない
    const issue = await client.post('/api/settings/api-tokens', {
      data: { name: 'nested', scope: 'read', expiresInDays: 30 },
    })
    expect(issue.status()).toBe(403)
    await client.dispose()

    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByText(`CLI（${name}）`).first()).toBeVisible()
  })

  test('書き込みの回数の上限に達すると 429 を返し、読み取りと画面からの操作は続けられる', async ({ request }) => {
    const created = await request.post('/api/settings/api-tokens', {
      data: { name: tokenName, scope: 'write', expiresInDays: 30 },
    })
    expect(created.status()).toBe(201)
    const client = await tokenClient((await created.json()).value)

    // 数えている間にも回復するため、上限の 120 回より多く送る。入力エラーになる内容なので、何も登録されない
    const statuses: number[] = []
    for (let i = 0; i < 15 && !statuses.includes(429); i++) {
      const batch = await Promise.all(Array.from({ length: 20 }, () => client.post('/api/notes', { data: {} })))
      statuses.push(...batch.map((res) => res.status()))
    }
    expect(statuses.filter((status) => status === 400).length).toBeGreaterThanOrEqual(120)
    expect(new Set(statuses)).toEqual(new Set([400, 429]))

    // 別のルートでも同じ残り回数を見る。1 回ずつでは回復が追いつくことがあるため、まとめて送る
    const others = await Promise.all(
      Array.from({ length: 20 }, () => client.post('/api/inventory/credentials', { data: {} })),
    )
    const limited = others.find((res) => res.status() === 429)
    expect(limited?.headers()['retry-after']).toMatch(/^[1-9]\d*$/)
    expect(await limited?.json()).toMatchObject({ code: 'RATE_LIMITED' })

    expect((await client.get('/api/me')).status()).toBe(200)
    expect((await request.post('/api/notes', { data: {} })).status()).toBe(400)
    await client.dispose()
  })

  test('無効なトークンはログイン画面へリダイレクトせず 401 を返す', async () => {
    const client = await tokenClient('seiton_pat_invalid')
    const res = await client.get('/api/tasks', { maxRedirects: 0 })
    expect(res.status()).toBe(401)
    expect(await res.json()).toMatchObject({ code: 'TOKEN_INVALID' })
    await client.dispose()
  })
})
