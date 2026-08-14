import { generateKeyPairSync } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { uniqueName } from './helpers'

// GitHub からダウンロードできる .pem と同じ PKCS#1 形式のテスト用鍵
// （インテグレーション作成時は外部 API を呼ばないため、パース可能な鍵であればよい）
function generateTestPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
}

test.describe('インテグレーション', () => {
  test('GitHub インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('GitHub-E2E')

    await page.goto('/integrations')

    // 利用可能なインテグレーションから GitHub を接続
    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Actions Secrets / Organization Secrets をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('GitHub を接続')).toBeVisible()
    await dialog.getByPlaceholder('GitHub', { exact: true }).fill(displayName)
    await dialog.getByPlaceholder('123456', { exact: true }).fill('12345')
    await dialog
      .getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')
      .fill(generateTestPrivateKey())
    await dialog.getByPlaceholder('12345678', { exact: true }).fill('678')
    await dialog.getByRole('button', { name: '作成する' }).click()

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    // 切断
    await card.getByRole('button', { name: '切断', exact: true }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByText('インテグレーションの切断')).toBeVisible()
    await deleteDialog.getByRole('button', { name: '切断する' }).click()

    await expect(card).toBeHidden()
  })

  test('パースできない GitHub App 秘密鍵はエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('GitHub-E2E-Invalid')

    await page.goto('/integrations')

    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Actions Secrets / Organization Secrets をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('GitHub を接続')).toBeVisible()
    await dialog.getByPlaceholder('GitHub', { exact: true }).fill(displayName)
    await dialog.getByPlaceholder('123456', { exact: true }).fill('12345')
    await dialog
      .getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')
      .fill('-----BEGIN RSA PRIVATE KEY-----\ndummy-key-not-parseable\n-----END RSA PRIVATE KEY-----')
    await dialog.getByPlaceholder('12345678', { exact: true }).fill('678')
    await dialog.getByRole('button', { name: '作成する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('GitHub App の秘密鍵をパースできませんでした', { exact: false })).toBeVisible()

    // 再読み込みしてもインテグレーションが作られていないことを確認する。
    // ダイアログを開いたまま数えると「まだ描画されていないだけ」でも通ってしまうため、
    // サーバーから取得し直した一覧に対して検証する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    ).toHaveCount(0)
  })

  test('改行が壊れた GitHub App 秘密鍵は修復されて保存される', async ({ page }) => {
    const displayName = uniqueName('GitHub-E2E-Mangled')
    // staging で DECODER routines::unsupported を引き起こした「改行がスペースに化けた鍵」
    const mangledKey = generateTestPrivateKey().replace(/\n/g, ' ')

    await page.goto('/integrations')

    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Actions Secrets / Organization Secrets をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('GitHub を接続')).toBeVisible()
    await dialog.getByPlaceholder('GitHub', { exact: true }).fill(displayName)
    await dialog.getByPlaceholder('123456', { exact: true }).fill('12345')
    await dialog.getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----').fill(mangledKey)
    await dialog.getByPlaceholder('12345678', { exact: true }).fill('678')
    await dialog.getByRole('button', { name: '作成する' }).click()

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    // 後始末: 作成したインテグレーションを切断
    await card.getByRole('button', { name: '切断', exact: true }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByText('インテグレーションの切断')).toBeVisible()
    await deleteDialog.getByRole('button', { name: '切断する' }).click()
    await expect(card).toBeHidden()
  })
})
