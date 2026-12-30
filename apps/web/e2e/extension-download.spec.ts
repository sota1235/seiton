import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const { version } = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../extension/package.json'), 'utf8'),
) as { version: string }

test.describe('Chrome 拡張の配布', () => {
  test('Integrations の画面から、拡張の zip をダウンロードできる', async ({ page }) => {
    await page.goto('/integrations')
    await page.getByRole('link', { name: 'Chrome 拡張' }).click()
    await expect(page.getByText(`バージョン ${version}`)).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('link', { name: '拡張をダウンロード' }).click()
    const download = await downloadPromise

    expect(download.suggestedFilename()).toBe('seiton-sync.zip')
    const content = fs.readFileSync(await download.path())
    // zip の目印。ログイン画面などの HTML が落ちてきていないこと
    expect(content.subarray(0, 2).toString()).toBe('PK')
    expect(content.includes('manifest.json')).toBe(true)
  })

  test('拡張に、配布しているバージョンを知らせる', async ({ request }) => {
    const res = await request.get('/api/extension/session', { headers: { 'x-seiton-client': 'extension' } })
    expect(await res.json()).toMatchObject({ latestExtensionVersion: version })
  })

  test.describe('未ログイン', () => {
    test.use({ storageState: { cookies: [], origins: [] } })

    test('zip をダウンロードできない', async ({ request }) => {
      const res = await request.get('/extension/seiton-sync.zip', { maxRedirects: 0 })
      expect(res.status()).toBe(307)
    })
  })
})
