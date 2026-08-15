import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER } from './env'
import { createLocation, createServiceFixture, uniqueName } from './helpers'

test.describe('タスク一覧', () => {
  test('未紐付けの Location がタスクとして表示され、詳細に遷移できる', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)

    await page.goto('/inbox')
    // タブのアクセシブルネームは件数バッジ描画後「未紐付け N」になるため前方一致で指定
    // （「Note未紐付け」タブは先頭が異なるためマッチしない）
    await page.getByRole('button', { name: /^未紐付け/ }).click()

    await expect(page.getByText(identifier)).toBeVisible()
    await page.getByText(identifier).click()
    await expect(page).toHaveURL(new RegExp(`/inventory/${location.id}$`))
  })

  test('My Task フィルタで自分に割り当てられたタスクのみに絞り込める', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    // 作成時に管理者を指定しなければ作成者（＝ログイン中のユーザー）が管理者になる
    const myIdentifier = uniqueName('loc-mine')
    await createLocation(request, fixture, myIdentifier)
    // 他のユーザーだけを管理者にした Location は自分のタスクではない
    const othersIdentifier = uniqueName('loc-others')
    await createLocation(request, fixture, othersIdentifier, {
      adminUserIds: [E2E_MEMBER_USER.id],
    })

    await page.goto('/inbox')
    await expect(page.getByText(myIdentifier)).toBeVisible()
    await expect(page.getByText(othersIdentifier)).toBeVisible()

    await page.getByRole('button', { name: 'My Task' }).click()
    await expect(page).toHaveURL(/myTask=true/)
    await expect(page.getByText(myIdentifier)).toBeVisible()
    await expect(page.getByText(othersIdentifier)).toBeHidden()
  })
})
