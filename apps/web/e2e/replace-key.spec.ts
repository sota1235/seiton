import { test, expect } from '@playwright/test'
import { E2E_ADMIN_USER } from './env'
import { createCredential, createLocation, createServiceFixture, uniqueName } from './helpers'

test.describe('新しいキーへの引き継ぎ', () => {
  test('登録済みの Credential に引き継ぎ、互いのリンクで行き来して、記録を取り消せる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const otherService = await createServiceFixture(request)
    const names = { old: uniqueName('old'), next: uniqueName('next'), other: uniqueName('other') }
    const old = await createCredential(request, fixture, { name: names.old, purpose: 'デプロイ', rotationPeriodDays: 90 })
    const next = await createCredential(request, fixture, { name: names.next, purpose: '検証' })
    await createCredential(request, otherService, { name: names.other })
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)
    const linked = await request.post(`/api/inventory/credentials/${old.id}/links`, { data: { locationId: location.id } })
    expect(linked.ok()).toBe(true)

    await page.goto(`/inventory/credentials/${old.id}`)
    await page.getByRole('button', { name: '新しいキーに引き継ぐ' }).click()
    const dialog = page.getByRole('dialog')
    // 候補は同じサービス・キータイプだけで、自分自身は出ない
    await expect(dialog.getByRole('listitem')).toHaveCount(1)
    await dialog.getByRole('button', { name: names.next }).click()

    await expect(dialog.getByText(names.next)).toBeVisible()
    await expect(dialog.getByText('1 件を紐付け')).toBeVisible()
    await expect(dialog.getByText('「検証」から「デプロイ」に変更')).toBeVisible()
    await dialog.getByRole('checkbox', { name: '用途', exact: true }).uncheck()
    await dialog.getByRole('button', { name: '引き継ぐ', exact: true }).click()

    // 新しいキーの詳細に移り、古いキーの失効を案内する
    await expect(page).toHaveURL(new RegExp(`/inventory/credentials/${next.id}$`))
    await expect(page.getByRole('heading', { name: names.next })).toBeVisible()
    await expect(page.getByText('古いキーから切り替え中')).toBeVisible()
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
    await expect(page.getByText('検証', { exact: true })).toBeVisible()
    await expect(page.getByText('90日')).toBeVisible()

    // 古いキーには入れ替え先が出て、もう一度は引き継げない
    await page.getByRole('link', { name: names.old }).first().click()
    await expect(page.getByRole('heading', { name: names.old })).toBeVisible()
    await expect(page.getByRole('link', { name: names.next }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: '廃止予定を取り消す' })).toBeVisible()
    await expect(page.getByRole('button', { name: '新しいキーに引き継ぐ' })).toHaveCount(0)

    await page.getByRole('button', { name: '入れ替えの記録を取り消す' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '記録を取り消す' }).click()
    await expect(page.getByRole('button', { name: '新しいキーに引き継ぐ' })).toBeVisible()
    await expect(page.getByText('キーの入れ替えの記録を取り消し')).toBeVisible()
  })

  test('新しいキーを登録しながら引き継げる。戻っても入力は消えない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const oldName = uniqueName('old')
    const newName = uniqueName('new')
    const old = await createCredential(request, fixture, { name: oldName })

    await page.goto(`/inventory/credentials/${old.id}`)
    await page.getByRole('button', { name: '新しいキーに引き継ぐ' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '新しい Credential', exact: true }).click()
    await expect(dialog.getByLabel('名前')).toHaveValue(oldName)
    await dialog.getByLabel('名前').fill(newName)
    await dialog.getByLabel('識別ヒント').fill('ab12')
    await dialog.getByRole('button', { name: '引き継ぐ内容を確認' }).click()

    await expect(dialog.getByText(`${E2E_ADMIN_USER.name} を管理者に追加`)).toBeVisible()
    await dialog.getByRole('button', { name: '戻る' }).click()
    await expect(dialog.getByLabel('名前')).toHaveValue(newName)
    await dialog.getByRole('button', { name: '引き継ぐ内容を確認' }).click()
    await dialog.getByRole('button', { name: '引き継ぐ', exact: true }).click()

    await expect(page.getByRole('heading', { name: newName })).toBeVisible()
    await expect(page.getByText('ab12', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: `${E2E_ADMIN_USER.name} を管理者から外す` })).toBeVisible()
  })
})
