import { expect, test, type Page } from '@playwright/test'
import { createTeam, seedIntegrationOnly, uniqueName } from './helpers'

/**
 * Content-Security-Policy（src/lib/security-headers.ts）が画面を壊していないこと。
 * ポリシーの中身は単体テストで、レスポンスに付いていることは noindex.spec.ts で確かめる。
 *
 * 違反があるとブラウザがスクリプトやスタイルを黙って遮断し、画面の一部だけが動かなくなる。
 *
 * eval の違反は、本番ビルド（E2E_SERVER_MODE=start。CI はこちら）でだけ検出できる。
 * 開発サーバーのポリシーは eval を許可する
 */

type CspWindow = Window & { __cspViolations: string[] }

/** ブラウザが報告する CSP の違反を、ページの読み込み前から記録する */
async function recordCspViolations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as unknown as CspWindow
    target.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      target.__cspViolations.push(`${event.effectiveDirective}: ${event.blockedURI}`)
    })
  })
}

/**
 * いま開いている画面で記録した違反を返す。
 * 違反は画面のスクリプトが動いたときに起きる。サーバーが描画した見出しはスクリプトが動く前から
 * 見えているため、ブラウザの処理が落ち着くのを待ってから読む（待たないと、起きる前に「違反なし」と読んでしまう）
 */
function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        requestIdleCallback(() => resolve((window as unknown as CspWindow).__cspViolations))
      }),
  )
}

test.describe('Content-Security-Policy', () => {
  test('記録の仕組みが、ポリシーに違反する読み込みを検出できる', async ({ page }) => {
    await recordCspViolations(page)
    await page.goto('/docs')

    // 外部の画像は img-src で許可していない。リクエストは送られる前にブラウザが止める
    await page.evaluate(() => {
      const image = document.createElement('img')
      image.src = 'https://images.example.invalid/pixel.png'
      document.body.append(image)
    })

    await expect.poll(() => cspViolations(page)).toEqual(['img-src: https://images.example.invalid/pixel.png'])
  })

  test('主要な画面は、ポリシーに違反するリソースを読み込まない', async ({ page, request }) => {
    const team = await createTeam(request, uniqueName('CspTeam'))
    const { integrationId } = await seedIntegrationOnly(uniqueName('CspCheck'))
    await recordCspViolations(page)

    const paths = [
      '/inbox',
      '/inventory',
      '/integrations',
      '/integrations/issues',
      '/integrations/history',
      // 以前は、ブラウザ向けに同梱された Node.js の代替実装が、読み込み時に eval を試していた
      // （入り込まないことは src/lib/client-bundle.test.ts が検査する）
      `/integrations/${integrationId}`,
      '/teams',
      '/notes',
      '/users',
      '/settings/services',
      '/settings/api-tokens',
      '/docs',
      '/docs/integrations/github',
      // ここから 3 つは、ブラウザで Zod のスキーマを作る画面。Zod は eval を使えるかを試すため、
      // 試さない設定（src/instrumentation-client.ts）が外れると違反になる
      `/teams/${team.id}`,
      '/settings/organization',
      `/cli/authorize?port=51234&state=${'s'.repeat(22)}&code_challenge=${'c'.repeat(43)}&v=2`,
    ]
    for (const path of paths) {
      const response = await page.goto(path)

      expect(response?.status(), path).toBe(200)
      await expect(page.getByRole('heading').first()).toBeVisible()
      expect(await cspViolations(page), path).toEqual([])
    }
  })
})

test.describe('Content-Security-Policy（未ログイン）', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('ログイン画面は、ポリシーに違反するリソースを読み込まない', async ({ page }) => {
    await recordCspViolations(page)

    await page.goto('/login')

    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    expect(await cspViolations(page)).toEqual([])
  })
})
