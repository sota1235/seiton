import { expect, test } from '@playwright/test'

test.describe('ドキュメント', () => {
  test('一覧から各ドキュメントへ遷移できる', async ({ page }) => {
    await page.goto('/docs')

    await expect(page.getByRole('heading', { name: 'ドキュメント', exact: true })).toBeVisible()

    // 一覧に全セクションが表示される
    await expect(page.getByRole('heading', { name: 'インテグレーション' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '設定' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'インベントリ' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'CLI', exact: true })).toBeVisible()

    // 一覧ページに目次サイドバーは表示しない（同名リンクの二重表示を避ける）
    await expect(page.getByRole('navigation', { name: 'ドキュメント目次' })).toBeHidden()

    // 一覧 → 詳細
    await page.getByRole('link', { name: /GitHub インテグレーションのセットアップ/ }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'GitHub インテグレーションのセットアップ' }),
    ).toBeVisible()

    // 詳細 → 一覧へ戻る
    await page.getByRole('link', { name: 'ドキュメント一覧' }).click()
    await expect(page.getByRole('heading', { name: 'ドキュメント', exact: true })).toBeVisible()
  })

  test('サイドバーの目次から他のドキュメントへ移動できる', async ({ page }) => {
    await page.goto('/docs/integrations/github')

    const nav = page.getByRole('navigation', { name: 'ドキュメント目次' })

    // 現在表示中のページがハイライトされる
    await expect(
      nav.getByRole('link', { name: 'GitHub インテグレーションのセットアップ' }),
    ).toHaveAttribute('aria-current', 'page')

    // 一覧に戻らず別のドキュメントへ直接移動できる
    await nav.getByRole('link', { name: 'サービス設定の考え方' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'サービス設定の考え方' }),
    ).toBeVisible()
    await expect(nav.getByRole('link', { name: 'サービス設定の考え方' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  test('存在しないドキュメントは 404 になる', async ({ request }) => {
    const res = await request.get('/docs/integrations/no-such-doc')
    expect(res.status()).toBe(404)
  })

  test('ドキュメント内のリンクは新しいタブで開く', async ({ page }) => {
    await page.goto('/docs/inventory/manual-registration')

    const crossRef = page
      .getByTestId('docs-markdown')
      .getByRole('link', { name: 'サービス設定の考え方' })
    await expect(crossRef).toHaveAttribute('target', '_blank')

    const popupPromise = page.waitForEvent('popup')
    await crossRef.click()
    const opened = await popupPromise
    await expect(opened.getByRole('heading', { level: 1, name: 'サービス設定の考え方' })).toBeVisible()
  })

  test.describe('モバイル幅', () => {
    test.use({ viewport: { width: 375, height: 720 } })

    test('広いテーブルはページを横に広げず、テーブル内で横スクロールできる', async ({ page }) => {
      await page.goto('/docs/integrations/github')

      const table = page.getByTestId('docs-markdown').locator('table').first()
      await expect(table).toBeVisible()

      const metrics = await page.evaluate(() => {
        const root = document.documentElement
        const el = document.querySelector('[data-testid="docs-markdown"] table')
        const wrapper = el?.parentElement
        return {
          pageOverflows: root.scrollWidth > root.clientWidth,
          wrapperScrollable: !!wrapper && wrapper.scrollWidth > wrapper.clientWidth,
        }
      })

      // ページ全体は横に広がらず、はみ出す分はテーブルのコンテナ内で完結する
      expect(metrics.pageOverflows).toBe(false)
      expect(metrics.wrapperScrollable).toBe(true)
    })

    test('目次サイドバーは表示されない（一覧ページと戻りリンクで代替する）', async ({ page }) => {
      await page.goto('/docs/integrations/github')

      await expect(
        page.getByRole('heading', { level: 1, name: 'GitHub インテグレーションのセットアップ' }),
      ).toBeVisible()
      // getByRole は非表示要素にマッチしないため、コンポーネントの削除・改名でも
      // 素通りしてしまう。属性ロケータで「DOM には存在するが非表示」を検証する
      const nav = page.locator('nav[aria-label="ドキュメント目次"]')
      await expect(nav).toBeAttached()
      await expect(nav).toBeHidden()
      await expect(page.getByRole('link', { name: 'ドキュメント一覧' })).toBeVisible()
    })
  })

  test.describe('未認証', () => {
    // 既定（playwright.config.ts）は認証済みのため、空の storageState で上書きする。
    // ドキュメントはオンボーディング中（ログイン前）でも読める必要がある
    test.use({ storageState: { cookies: [], origins: [] } })

    test('ログインなしでドキュメントを閲覧できる', async ({ page }) => {
      await page.goto('/docs/integrations/github')

      await expect(page).toHaveURL(/\/docs\/integrations\/github$/)
      await expect(
        page.getByRole('heading', { level: 1, name: 'GitHub インテグレーションのセットアップ' }),
      ).toBeVisible()
    })
  })
})

test.describe('ドキュメントへの導線', () => {
  test('GitHub 接続ダイアログからセットアップ手順を新しいタブで開ける', async ({ page }) => {
    await page.goto('/integrations')

    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Actions Secrets / Organization Secrets をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('GitHub を接続')).toBeVisible()

    const docsLink = dialog.getByRole('link', { name: 'GitHub App の作成とセットアップ手順を見る' })
    await expect(docsLink).toHaveAttribute('href', '/docs/integrations/github')

    // 入力途中のフォームを失わないよう新しいタブで開く
    const popupPromise = page.waitForEvent('popup')
    await docsLink.click()
    const docsPage = await popupPromise
    await expect(
      docsPage.getByRole('heading', { level: 1, name: 'GitHub インテグレーションのセットアップ' }),
    ).toBeVisible()
  })

  test('AWS 接続ダイアログからセットアップ手順を新しいタブで開ける', async ({ page }) => {
    await page.goto('/integrations')

    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Secrets Manager / IAM Access Key をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('AWS を接続')).toBeVisible()

    const docsLink = dialog.getByRole('link', { name: 'IAM ロールの作成とセットアップ手順を見る' })
    await expect(docsLink).toHaveAttribute('href', '/docs/integrations/aws')

    const popupPromise = page.waitForEvent('popup')
    await docsLink.click()
    const docsPage = await popupPromise
    await expect(
      docsPage.getByRole('heading', { level: 1, name: 'AWS インテグレーションのセットアップ' }),
    ).toBeVisible()
  })
})
