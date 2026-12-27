import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER, MEMBER_STORAGE_STATE_PATH } from './env'
import { setUserRole, uniqueName } from './helpers'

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
