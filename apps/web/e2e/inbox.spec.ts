import { expect, test } from '@playwright/test'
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
    const identifier = uniqueName('loc')
    await createLocation(request, fixture, identifier)

    await page.goto('/inbox')
    await expect(page.getByText(identifier)).toBeVisible()

    // 管理者未設定の Location タスクは My Task には表示されない
    await page.getByRole('button', { name: 'My Task' }).click()
    await expect(page).toHaveURL(/myTask=true/)
    await expect(page.getByText(identifier)).toBeHidden()
  })
})
