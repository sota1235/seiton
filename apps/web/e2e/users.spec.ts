import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER } from './env'
import { seedOrganizationWithUsers, setUserRole } from './helpers'
import { storageStateFor } from './session'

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

    async function changeRole(role: 'admin' | 'member', expectedBadge: string) {
      await memberRow.getByRole('button').click()
      await page.getByRole('button', { name: 'ロールを変更する' }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByRole('heading', { name: 'ロールを変更' })).toBeVisible()
      await dialog.getByRole('combobox').selectOption(role)
      await dialog.getByRole('button', { name: '変更する' }).click()
      await expect(memberRow.getByText(expectedBadge)).toBeVisible()
    }

    await expect(memberRow.getByText('メンバー')).toBeVisible()

    // member → admin
    await changeRole('admin', '管理者')
    // admin → member に戻す（他テストへの影響を避けるため）
    await changeRole('member', 'メンバー')
  })

  test('2 人の管理者が同時に互いを降格しても、管理者が 0 人にならない', async ({ playwright, baseURL }) => {
    // 管理者が 0 人になると、ロールを変更できる人がいなくなり画面からは復旧できない。
    // 競合は起きたり起きなかったりするため数回繰り返す（直っていれば何回やっても 1 人残る）
    for (let round = 0; round < 3; round++) {
      // 共有の E2E 組織の管理者を減らすと他のテストが動かなくなるため、専用の組織で確かめる
      const { users } = await seedOrganizationWithUsers(['admin', 'admin'])
      const [adminA, adminB] = users as [(typeof users)[number], (typeof users)[number]]
      const asAdminA = await playwright.request.newContext({
        baseURL,
        storageState: await storageStateFor(adminA),
      })
      const asAdminB = await playwright.request.newContext({
        baseURL,
        storageState: await storageStateFor(adminB),
      })

      const responses = await Promise.all([
        asAdminA.patch(`/api/users/${adminB.id}`, { data: { role: 'member' } }),
        asAdminB.patch(`/api/users/${adminA.id}`, { data: { role: 'member' } }),
      ])
      const statuses = responses.map((res) => res.status())

      // 成功するのは片方だけ。もう片方は「最後の管理者」(409) か、
      // 先に降格されていて権限がない (403) のどちらかで、500 にはならない
      expect(statuses.filter((status) => status === 200)).toHaveLength(1)
      expect([403, 409]).toContain(statuses.find((status) => status !== 200))

      const list = await asAdminA.get('/api/users')
      const { items } = (await list.json()) as { items: Array<{ role: string }> }
      expect(items.filter((item) => item.role === 'admin')).toHaveLength(1)

      await asAdminA.dispose()
      await asAdminB.dispose()
    }
  })

  test('自分自身のロール変更メニューは表示されない', async ({ page }) => {
    await page.goto('/users')
    const selfRow = page.getByRole('row').filter({ hasText: E2E_ADMIN_USER.email })
    await expect(selfRow).toBeVisible()

    await expect(selfRow.getByRole('button')).toHaveCount(0)
  })
})
