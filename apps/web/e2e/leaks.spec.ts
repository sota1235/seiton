import { randomBytes } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { createCredential, createServiceFixture, seedIntegrationOnly, showOnlyTasks, uniqueName } from './helpers'

const newKeyId = () => `AKIA${randomBytes(8).toString('hex').toUpperCase()}`
const COMMIT = 'c'.repeat(40)

async function importLeak(request: APIRequestContext, identifier: string, place: Record<string, unknown> = {}) {
  const repository = `e2e/${uniqueName('repo')}`
  const res = await request.post('/api/leaks/import', {
    data: {
      source: 'gitleaks',
      findings: [
        {
          kind: 'aws_access_key',
          identifier,
          repository,
          repositoryHost: 'github.com',
          path: 'config/.env',
          line: 12,
          commitSha: COMMIT,
          ...place,
        },
      ],
    },
  })
  expect(res.ok(), await res.text()).toBe(true)
  return repository
}

test.describe('漏洩したキー', () => {
  test('台帳にあるキーを Task から開き、対応不要にして、取り消せる', async ({ page, request }) => {
    const name = uniqueName('leaked')
    const identifier = newKeyId()
    await createCredential(request, await createServiceFixture(request), { name, identifierHint: identifier })
    const repository = await importLeak(request, identifier)

    await showOnlyTasks(page, name)
    await page.goto('/inbox')
    await page.getByRole('button', { name: /^漏洩/ }).click()
    const row = page.getByRole('listitem').filter({ hasText: name })
    await expect(row).toContainText(repository)
    await row.getByRole('link').click()

    const leak = page.getByTestId('leak-places-section')
    await expect(leak.getByRole('link', { name: repository })).toHaveAttribute(
      'href',
      `https://github.com/${repository}/blob/${COMMIT}/config/.env#L12`,
    )
    await leak.getByRole('button', { name: '対応不要にする' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('理由').selectOption({ label: 'リスクを受け入れる' })
    await dialog.getByLabel('メモ').fill('月末に廃止する')
    await dialog.getByRole('button', { name: '対応不要にする' }).click()
    await expect(dialog).toBeHidden()
    await expect(leak).toContainText('理由: リスクを受け入れる')
    await expect(leak).toContainText('月末に廃止する')

    await page.goto('/inbox?tab=leaked')
    await page.getByLabel('対応不要にしたものも表示').check()
    await expect(row).toContainText('対応不要')
    await page.getByLabel('対応不要にしたものも表示').uncheck()
    await expect(page.getByText('読み込み中')).toBeHidden()
    await expect(row).toBeHidden()

    // 表示の切り替えは URL に残り、開き直しても同じ一覧になる
    await page.getByLabel('対応不要にしたものも表示').check()
    await expect(page).toHaveURL(/includeDismissed=true/)
    await page.reload()
    await row.getByRole('link').click()
    await leak.getByRole('button', { name: '対応不要を取り消す' }).click()
    await expect(leak.getByRole('button', { name: '対応不要にする' })).toBeVisible()

    await page.goto('/inbox?tab=leaked')
    await expect(row).toBeVisible()
    await expect(row).not.toContainText('対応不要')
  })

  test('対応不要にした後に別の場所で見つかると、もう一度 Task に出る', async ({ page, request }) => {
    const name = uniqueName('leaked')
    const identifier = newKeyId()
    const credential = await createCredential(request, await createServiceFixture(request), {
      name,
      identifierHint: identifier,
    })
    await importLeak(request, identifier)
    const detail = await request.get(`/api/inventory/credentials/${credential.id}`)
    const { leak } = (await detail.json()) as { leak: { id: string; places: { firstDetectedAt: string }[] } }
    const dismissed = await request.post(`/api/leaks/${leak.id}/dismissal`, {
      data: { reason: 'test', coveredUntil: leak.places[0]!.firstDetectedAt },
    })
    expect(dismissed.status()).toBe(204)

    const repository = await importLeak(request, identifier)
    await showOnlyTasks(page, repository)
    await page.goto('/inbox?tab=leaked')
    await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText(`${repository} ほか 1 箇所`)
  })

  test('台帳にないキーを Credential として登録すると、その詳細で対応できる', async ({ page, request }) => {
    await seedIntegrationOnly(uniqueName('AWS'), 'aws')
    const service = await createServiceFixture(request)
    const identifier = newKeyId()
    const repository = await importLeak(request, identifier)

    await showOnlyTasks(page, repository)
    await page.goto('/inbox?tab=leaked')
    const row = page.getByRole('listitem').filter({ hasText: repository })
    await expect(row).toContainText('台帳になし')
    await row.getByRole('link').click()
    await expect(page.getByText(identifier)).toBeVisible()
    const leakUrl = page.url()

    await page.getByRole('button', { name: 'Credential を登録' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('識別ヒント')).toHaveValue(identifier)
    await dialog.getByLabel('名前', { exact: true }).fill(uniqueName('registered'))
    await dialog.getByLabel('サービス').selectOption({ label: service.serviceName })
    await dialog.getByLabel('キータイプ').selectOption({ label: service.keyTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()

    await expect(page).toHaveURL(/\/inventory\/credentials\//)
    await expect(page.getByTestId('leak-places-section')).toContainText(repository)

    // 登録前の URL を開いても、Credential の詳細に移る
    await page.goto(leakUrl)
    await expect(page).toHaveURL(/\/inventory\/credentials\//)
  })
})
