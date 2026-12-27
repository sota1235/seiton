import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER, MEMBER_STORAGE_STATE_PATH } from './env'
import { createAuthenticatedStorageState } from './global-setup'
import { createMemberUser, setUserRole, uniqueName } from './helpers'

test.describe('ユーザー管理', () => {
  test('ユーザー一覧に組織のユーザーが表示される', async ({ page }) => {
    await page.goto('/users')

    // サイドバーにもログイン中のユーザーのメールが出るため、一覧のセルに限定する
    // （getByText だとテーブル描画のタイミング次第で 2 件マッチして strict mode 違反になる）
    await expect(page.getByRole('cell', { name: E2E_ADMIN_USER.email })).toBeVisible()
    await expect(page.getByRole('cell', { name: E2E_MEMBER_USER.email })).toBeVisible()
  })

  test('他のユーザーのロールを変更できる', async ({ page, request }) => {
    // 前回の試行が昇格と復元の間で失敗していても影響を受けないよう、
    // テスト対象の共有ユーザーを API でベースライン（member）に戻してから開始する
    // （同一ロールを選ぶと「変更する」が disabled になり、UI からは復旧できないため）
    await setUserRole(request, E2E_MEMBER_USER.id, 'member')

    await page.goto('/users')
    const memberRow = page.getByRole('row').filter({ hasText: E2E_MEMBER_USER.email })
    await expect(memberRow).toBeVisible()

    async function changeRole(role: 'admin' | 'member', expectedRole: string) {
      await memberRow.getByRole('button', { name: 'ロールを変更' }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByRole('heading', { name: 'ロールを変更' })).toBeVisible()
      await dialog.getByRole('combobox').selectOption(role)
      await dialog.getByRole('button', { name: '変更する' }).click()
      await expect(memberRow.getByText(expectedRole)).toBeVisible()
    }

    await expect(memberRow.getByText('メンバー')).toBeVisible()

    // member → admin
    await changeRole('admin', '管理者')
    // admin → member に戻す（他テストへの影響を避けるため）
    await changeRole('member', 'メンバー')
  })

  test('自分自身のロールを変更するボタンは表示されない', async ({ page }) => {
    await page.goto('/users')
    const selfRow = page.getByRole('row').filter({ hasText: E2E_ADMIN_USER.email })
    await expect(selfRow).toBeVisible()

    await expect(selfRow.getByRole('button')).toHaveCount(0)
  })

  test('招待して、取り消せる。招待できないときは理由を出す', async ({ page }) => {
    const email = `${uniqueName('invite').toLowerCase()}@partner.example`
    await page.goto('/users')
    await page.getByRole('button', { name: 'ユーザーを招待' }).click()
    const dialog = page.getByRole('dialog')

    await dialog.getByLabel('メールアドレス').fill(E2E_MEMBER_USER.email)
    await dialog.getByRole('button', { name: '招待する' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('このメールアドレスの人は、すでに組織にいます')

    await dialog.getByLabel('メールアドレス').fill(email)
    await dialog.getByLabel('ロール').selectOption('admin')
    await dialog.getByRole('button', { name: '招待する' }).click()
    await expect(dialog).toBeHidden()

    const row = page.getByTestId('invitations').getByRole('row').filter({ hasText: email })
    await expect(row).toContainText('管理者')
    await row.getByRole('button', { name: '招待を取り消す' }).click()
    await dialog.getByRole('button', { name: '取り消す' }).click()
    await expect(row).toBeHidden()
  })

  test('ロールの変更は、ログイン中の人の画面にも再ログインなしで反映される', async ({ request, browser }, testInfo) => {
    const user = await createMemberUser()
    const statePath = testInfo.outputPath('role-changed-user.json')
    await createAuthenticatedStorageState(user, statePath)
    const context = await browser.newContext({ storageState: statePath })
    const theirPage = await context.newPage()
    // /users の表示は API が返すロールで決まる。セッションのロールで決まる /teams で確かめる
    const heading = theirPage.getByRole('heading', { name: 'Teams' })
    const createButton = theirPage.getByRole('button', { name: 'チームを作成' })

    await theirPage.goto('/teams')
    await expect(heading).toBeVisible()
    await expect(createButton).toBeHidden()

    await setUserRole(request, user.id, 'admin')
    await theirPage.goto('/teams')
    await expect(createButton).toBeVisible()

    await setUserRole(request, user.id, 'member')
    await theirPage.goto('/teams')
    await expect(heading).toBeVisible()
    await expect(createButton).toBeHidden()
    await context.close()
  })

  test('組織から外すと、ログイン中の画面も API もすぐに使えなくなる', async ({ page, browser }, testInfo) => {
    const user = await createMemberUser()
    const statePath = testInfo.outputPath('removed-user.json')
    await createAuthenticatedStorageState(user, statePath)
    const context = await browser.newContext({ storageState: statePath })
    const theirPage = await context.newPage()
    await theirPage.goto('/users')
    await expect(theirPage.getByRole('cell', { name: user.email })).toBeVisible()

    await page.goto('/users')
    const row = page.getByRole('row').filter({ hasText: user.email })
    await row.getByRole('button', { name: '組織から外す' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(user.name)
    await dialog.getByRole('button', { name: '組織から外す' }).click()
    await expect(row).toBeHidden()

    await theirPage.goto('/users')
    await expect(theirPage).toHaveURL(/\/login$/)
    const res = await context.request.get('/api/users', { maxRedirects: 0 })
    expect(res.status()).toBe(307)
    await context.close()
  })

  test.describe('member', () => {
    test.use({ storageState: MEMBER_STORAGE_STATE_PATH })

    test('招待の操作を表示しない', async ({ page }) => {
      await page.goto('/users')
      await expect(page.getByRole('cell', { name: E2E_MEMBER_USER.email })).toBeVisible()
      await expect(page.getByRole('button')).toHaveText(['サインアウト'])
      await expect(page.getByTestId('invitations')).toBeHidden()
    })
  })
})
