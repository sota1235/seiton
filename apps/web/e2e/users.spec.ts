import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER } from './env'
import { createTeam, seedOrganizationWithUsers, setUserRole, uniqueName } from './helpers'
import { SESSION_COOKIE_NAME, storageStateFor } from './session'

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

      // 成功するのは片方だけ。もう片方は、処理される前に降格されていて権限がない (403)。
      // 500 にはならない
      expect(statuses.filter((status) => status === 200)).toHaveLength(1)
      expect(statuses.filter((status) => status === 403)).toHaveLength(1)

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

test.describe('ユーザーの無効化', () => {
  // 共有の E2E 組織のユーザーを無効化すると他のテストが動かなくなるため、
  // どのテストも専用の組織（seedOrganizationWithUsers）で確かめる

  test('管理者がユーザーを無効化すると、そのユーザーはサインイン中でも使えなくなる', async ({
    browser,
    playwright,
    baseURL,
  }) => {
    const { users } = await seedOrganizationWithUsers(['admin', 'member'])
    const [admin, member] = users as [(typeof users)[number], (typeof users)[number]]
    const memberSession = await storageStateFor(member)
    const asMember = await playwright.request.newContext({ baseURL, storageState: memberSession })
    const adminContext = await browser.newContext({ baseURL, storageState: await storageStateFor(admin) })
    const memberContext = await browser.newContext({ baseURL, storageState: memberSession })

    // 無効化の前は、メンバーのセッションで API を使える
    expect((await asMember.get('/api/tasks')).status()).toBe(200)

    const page = await adminContext.newPage()
    await page.goto('/users')
    const memberRow = page.getByRole('row').filter({ hasText: member.email })
    // 行が表示されてから確かめる（一覧の読み込み中は行が無く、「無効が 0 件」は常に成り立つため）
    await expect(memberRow).toBeVisible()
    await expect(memberRow.getByText('無効', { exact: true })).toHaveCount(0)

    await memberRow.getByRole('button', { name: `${member.name} の操作` }).click()
    await page.getByRole('button', { name: '無効化する' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'ユーザーを無効化' })).toBeVisible()
    await expect(dialog.getByText(member.email)).toBeVisible()
    await dialog.getByRole('button', { name: '無効化する' }).click()

    await expect(dialog).toBeHidden()
    await expect(memberRow.getByText('無効', { exact: true })).toBeVisible()

    // サインイン中だったメンバーのセッションは、次のアクセスから使えない
    const api = await asMember.get('/api/tasks', { maxRedirects: 0 })
    expect(api.status()).toBe(307)
    expect(api.headers()['location']).toContain('/login')

    const memberPage = await memberContext.newPage()
    await memberPage.goto('/inbox')
    await expect(memberPage).toHaveURL(/\/login$/)
    await expect(memberPage.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    // 使えなくなったセッションの Cookie は、ブラウザから削除される
    const remaining = await memberContext.cookies()
    expect(remaining.filter((cookie) => cookie.name === SESSION_COOKIE_NAME)).toEqual([])

    // 無効化した管理者自身は、そのまま使える
    await page.reload()
    await expect(page.getByRole('row').filter({ hasText: admin.email })).toBeVisible()

    await asMember.dispose()
    await adminContext.close()
    await memberContext.close()
  })

  test('有効化すると再びサインインできるが、無効化より前のセッションは使えないまま', async ({
    browser,
    playwright,
    baseURL,
  }) => {
    const { users } = await seedOrganizationWithUsers(['admin', 'member'])
    const [admin, member] = users as [(typeof users)[number], (typeof users)[number]]
    const adminSession = await storageStateFor(admin)
    const asAdmin = await playwright.request.newContext({ baseURL, storageState: adminSession })
    // 無効化より前にサインインしていたセッション
    const withOldSession = await playwright.request.newContext({
      baseURL,
      storageState: await storageStateFor(member),
    })
    const adminContext = await browser.newContext({ baseURL, storageState: adminSession })

    const deactivated = await asAdmin.post(`/api/users/${member.id}/deactivate`)
    expect(deactivated.status(), await deactivated.text()).toBe(200)

    const page = await adminContext.newPage()
    await page.goto('/users')
    const memberRow = page.getByRole('row').filter({ hasText: member.email })
    await expect(memberRow.getByText('無効', { exact: true })).toBeVisible()

    await memberRow.getByRole('button', { name: `${member.name} の操作` }).click()
    await page.getByRole('button', { name: '有効化する' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'ユーザーを有効化' })).toBeVisible()
    // ロールは無効化の前のまま戻ることを案内する
    await expect(dialog.getByText('ロールは無効化の前と同じ（メンバー）です。')).toBeVisible()
    await dialog.getByRole('button', { name: '有効化する' }).click()

    await expect(dialog).toBeHidden()
    // 読み込み直した一覧で、有効なユーザーの行に戻っている。行の操作が「無効化する」になることで
    // 確かめる（一覧の読み込み中は行が無く、「無効が 0 件」だけでは読み込み直す前でも成り立つため）
    await memberRow.getByRole('button', { name: `${member.name} の操作` }).click()
    await expect(page.getByRole('button', { name: '無効化する' })).toBeVisible()
    await expect(page.getByRole('button', { name: '有効化する' })).toHaveCount(0)
    await expect(memberRow.getByText('無効', { exact: true })).toHaveCount(0)

    // 無効化より前のセッションは、有効化しても使えるようにならない
    //（乗っ取りを疑って無効化したアカウントを戻したときに、盗まれたセッションまで戻さない）
    const old = await withOldSession.get('/api/tasks', { maxRedirects: 0 })
    expect(old.status()).toBe(307)

    // 有効化の後にサインインし直したセッション（世代が 1 つ進んでいる）は使える
    const withNewSession = await playwright.request.newContext({
      baseURL,
      storageState: await storageStateFor(member, { sessionVersion: 1 }),
    })
    expect((await withNewSession.get('/api/tasks')).status()).toBe(200)

    await asAdmin.dispose()
    await withOldSession.dispose()
    await withNewSession.dispose()
    await adminContext.close()
  })

  test('無効化されたユーザーは選択肢に出ず、新たに割り当てることもできない。すでにある割り当ては残る', async ({
    playwright,
    baseURL,
  }) => {
    const { users } = await seedOrganizationWithUsers(['admin', 'member', 'member'])
    const [admin, member, other] = users as [
      (typeof users)[number],
      (typeof users)[number],
      (typeof users)[number],
    ]
    const asAdmin = await playwright.request.newContext({
      baseURL,
      storageState: await storageStateFor(admin),
    })
    // 無効化の前から所属しているチームと、無効化の後に追加を試みるチーム
    const joinedTeam = await createTeam(asAdmin, uniqueName('joined-team'))
    const otherTeam = await createTeam(asAdmin, uniqueName('other-team'))
    const joined = await asAdmin.post(`/api/teams/${joinedTeam.id}/members`, { data: { userId: member.id } })
    expect(joined.status(), await joined.text()).toBe(201)

    const deactivated = await asAdmin.post(`/api/users/${member.id}/deactivate`)
    expect(deactivated.status(), await deactivated.text()).toBe(200)

    // 選択肢に出ないだけでなく、API を直接呼んでも新たには割り当てられない
    //（無効化の前に開いていた選択肢から選んだ場合も、ここで止まる）
    const refused = await asAdmin.post(`/api/teams/${otherTeam.id}/members`, { data: { userId: member.id } })
    expect(refused.status()).toBe(404)
    const accepted = await asAdmin.post(`/api/teams/${otherTeam.id}/members`, { data: { userId: other.id } })
    expect(accepted.status(), await accepted.text()).toBe(201)

    // 無効化の前からの割り当ては、そのまま残る
    const team = await asAdmin.get(`/api/teams/${joinedTeam.id}`)
    const { team: teamBody } = (await team.json()) as { team: { members: Array<{ userId: string }> } }
    expect(teamBody.members.map((m) => m.userId)).toEqual([member.id])

    // 選択肢（管理者の追加・チームメンバーの追加など）が使う既定の一覧には含まれない
    const candidates = await asAdmin.get('/api/users')
    const candidateEmails = ((await candidates.json()) as { items: Array<{ email: string }> }).items.map(
      (item) => item.email,
    )
    expect(candidateEmails).toEqual(expect.arrayContaining([admin.email, other.email]))
    expect(candidateEmails).not.toContain(member.email)

    // ユーザー管理画面が使う一覧には、無効化した時刻付きで含まれる
    const all = await asAdmin.get('/api/users?includeDeactivated=true')
    const allItems = ((await all.json()) as { items: Array<{ email: string; deactivatedAt: string | null }> })
      .items
    expect(allItems.find((item) => item.email === member.email)?.deactivatedAt).toEqual(expect.any(String))
    expect(allItems.find((item) => item.email === other.email)?.deactivatedAt).toBeNull()

    await asAdmin.dispose()
  })

  test('メンバーは無効化できず、管理者も自分自身は無効化できない', async ({ browser, playwright, baseURL }) => {
    const { users } = await seedOrganizationWithUsers(['admin', 'member'])
    const [admin, member] = users as [(typeof users)[number], (typeof users)[number]]
    const memberSession = await storageStateFor(member)
    const asAdmin = await playwright.request.newContext({
      baseURL,
      storageState: await storageStateFor(admin),
    })
    const asMember = await playwright.request.newContext({ baseURL, storageState: memberSession })
    const memberContext = await browser.newContext({ baseURL, storageState: memberSession })

    // メンバーの画面には操作メニューが出ない
    const page = await memberContext.newPage()
    await page.goto('/users')
    await expect(page.getByRole('row').filter({ hasText: admin.email })).toBeVisible()
    await expect(page.getByRole('button', { name: /の操作$/ })).toHaveCount(0)

    // API を直接呼んでも拒否される
    expect((await asMember.post(`/api/users/${admin.id}/deactivate`)).status()).toBe(403)
    expect((await asMember.post(`/api/users/${admin.id}/reactivate`)).status()).toBe(403)

    const self = await asAdmin.post(`/api/users/${admin.id}/deactivate`)
    expect(self.status()).toBe(400)
    expect(await self.json()).toEqual({ error: '自分自身は無効化できません' })

    // どちらのユーザーも有効なまま
    const list = await asAdmin.get('/api/users?includeDeactivated=true')
    const { items } = (await list.json()) as { items: Array<{ deactivatedAt: string | null }> }
    expect(items.map((item) => item.deactivatedAt)).toEqual([null, null])

    await asAdmin.dispose()
    await asMember.dispose()
    await memberContext.close()
  })

  test('2 人の管理者が同時に互いを無効化しても、有効な管理者が 0 人にならない', async ({ playwright, baseURL }) => {
    // 有効な管理者が 0 人になると、ユーザーを管理できる人がいなくなり画面からは復旧できない。
    // 競合は起きたり起きなかったりするため数回繰り返す（直っていれば何回やっても 1 人残る）
    for (let round = 0; round < 3; round++) {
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
        asAdminA.post(`/api/users/${adminB.id}/deactivate`, { maxRedirects: 0 }),
        asAdminB.post(`/api/users/${adminA.id}/deactivate`, { maxRedirects: 0 }),
      ])
      const statuses = responses.map((res) => res.status())

      // 成功するのは片方だけ。もう片方は、処理される前に自分が無効化されている。
      // どの段階で気づくかによって、ログインへのリダイレクト (307)・401・403 のいずれかになる
      expect(statuses.filter((status) => status === 200)).toHaveLength(1)
      expect([307, 401, 403]).toContain(statuses.find((status) => status !== 200))

      const asWinner = [asAdminA, asAdminB][statuses.indexOf(200)]!
      const list = await asWinner.get('/api/users?includeDeactivated=true')
      const { items } = (await list.json()) as {
        items: Array<{ role: string; deactivatedAt: string | null }>
      }
      expect(items.filter((item) => item.role === 'admin' && item.deactivatedAt === null)).toHaveLength(1)
      expect(items.filter((item) => item.deactivatedAt !== null)).toHaveLength(1)

      await asAdminA.dispose()
      await asAdminB.dispose()
    }
  })
})
