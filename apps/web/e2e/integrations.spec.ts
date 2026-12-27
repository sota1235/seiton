import { generateKeyPairSync } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { seedIntegrationOnly, simulateScanCompletion, uniqueName } from './helpers'
import { E2E_GCP_TENANT_SERVICE_ACCOUNT, E2E_ORG } from './env'

// GitHub からダウンロードできる .pem と同じ PKCS#1 形式のテスト用鍵
// （インテグレーション作成時は外部 API を呼ばないため、パース可能な鍵であればよい）
function generateTestPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
}

// Google Cloud のサービスアカウントキー JSON（private_key は PKCS#8）
function buildServiceAccountKeyJson(privateKeyPem: string, type = 'service_account'): string {
  return JSON.stringify({
    type,
    project_id: 'admin-seiton',
    private_key_id: 'e2e-key-id',
    private_key: privateKeyPem,
    client_email: 'seiton-scan@admin-seiton.iam.gserviceaccount.com',
  })
}

test.describe('インテグレーション', () => {
  test('GitHub インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('GitHub-E2E')

    await page.goto('/integrations')
    await connectGitHubIntegration(page, displayName)

    // 一覧の行から詳細ページを開くと、接続設定と認証情報の状態が確認できる
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')
    await expect(settingRow(page, 'App ID')).toContainText('12345')

    await disconnectFromDetail(page, displayName)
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
    await dialog.getByRole('button', { name: '接続する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('秘密鍵の本文が壊れています', { exact: false })).toBeVisible()

    // 再読み込みしてもインテグレーションが作られていないことを確認する。
    // ダイアログを開いたまま数えると「まだ描画されていないだけ」でも通ってしまうため、
    // サーバーから取得し直した一覧に対して検証する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('改行が壊れた GitHub App 秘密鍵は修復されて保存される', async ({ page }) => {
    const displayName = uniqueName('GitHub-E2E-Mangled')
    // staging で DECODER routines::unsupported を引き起こした「改行がスペースに化けた鍵」
    const mangledKey = generateTestPrivateKey().replace(/\n/g, ' ')

    await page.goto('/integrations')
    await connectGitHubIntegration(page, displayName, { privateKey: mangledKey })

    // 修復されて保存され、設定済みとして表示される
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')

    // 後始末: 作成したインテグレーションを切断
    await disconnectFromDetail(page, displayName)
  })

  test('パースできない private_key を含むサービスアカウントキーはエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('GCP-E2E-Invalid')

    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Google Cloud', { exact: true }).fill(displayName)
    await selectGCPKeyMethod(dialog)
    await dialog
      .getByPlaceholder('{"type":"service_account"', { exact: false })
      .fill(buildServiceAccountKeyJson('not-a-parseable-key'))
    await selectGCPOrganizationScope(dialog, '761723565559')
    await dialog.getByRole('button', { name: '接続する' }).click()

    await expect(dialog.getByText(/^private_key に/)).toBeVisible()

    // 壊れた鍵で作成されていないことをサーバーから取得し直した一覧で確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('type が service_account でない JSON はエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('GCP-E2E-WrongType')
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string

    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Google Cloud', { exact: true }).fill(displayName)
    await selectGCPKeyMethod(dialog)
    await dialog
      .getByPlaceholder('{"type":"service_account"', { exact: false })
      .fill(buildServiceAccountKeyJson(pem, 'external_account'))
    await selectGCPOrganizationScope(dialog, '761723565559')
    await dialog.getByRole('button', { name: '接続する' }).click()

    await expect(dialog.getByText('サービスアカウントキーの JSON ではありません', { exact: false })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('改行が壊れたサービスアカウントキーは修復されて保存される', async ({ page }) => {
    const displayName = uniqueName('GCP-E2E-Mangled')
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    // JSON からコピーしたときに literal な \n のまま貼られたケース
    const mangled = buildServiceAccountKeyJson(pkcs8).replace(/\\n/g, '\\\\n')

    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Google Cloud', { exact: true }).fill(displayName)
    await selectGCPKeyMethod(dialog)
    await dialog.getByPlaceholder('{"type":"service_account"', { exact: false }).fill(mangled)
    await selectGCPOrganizationScope(dialog, '761723565559')
    await dialog.getByRole('button', { name: '接続する' }).click()

    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')

    await disconnectFromDetail(page, displayName)
  })

  test('キーレスを選ぶとテナント SA が発行され、付与するロールが案内される', async ({ page }) => {
    const tenantEmail = E2E_GCP_TENANT_SERVICE_ACCOUNT.email
    // テナント SA の発行は GCP の IAM API を呼ぶため、E2E ではレスポンスをモックする
    await page.route('**/api/integrations/gcp/tenant-service-account', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ email: tenantEmail }),
      }),
    )

    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    // 認証方式は未選択で、キー入力欄もスキャン範囲もまだ出ていない
    await expect(dialog.getByPlaceholder('{"type":"service_account"', { exact: false })).toBeHidden()
    await expect(dialog.getByRole('group', { name: 'スキャン範囲' })).toBeHidden()

    await dialog.getByRole('radio', { name: 'キーレス（推奨）' }).check()

    await expect(dialog.getByTestId('gcp-tenant-service-account')).toHaveText(tenantEmail)
    await expect(dialog.getByText('roles/iam.serviceAccountViewer')).toBeVisible()
    await expect(dialog.getByText('roles/secretmanager.viewer')).toBeVisible()
    await expect(dialog.getByText('roles/serviceusage.apiKeysViewer')).toBeVisible()
    // プロジェクト範囲では組織スキャン用のロールは案内しない
    await expect(dialog.getByText('roles/browser')).toBeHidden()

    // キー JSON の入力欄は出ない（キーを預からない方式のため）
    await expect(dialog.getByPlaceholder('{"type":"service_account"', { exact: false })).toBeHidden()

    // 組織全体に切り替えると roles/browser が追加で案内される
    await dialog.getByRole('group', { name: 'スキャン範囲' }).getByRole('radio', { name: '組織全体' }).check()
    await expect(dialog.getByText('roles/browser')).toBeVisible()
  })

  test('キーレスで Google Cloud インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('GCP-E2E-Keyless')
    const tenantEmail = E2E_GCP_TENANT_SERVICE_ACCOUNT.email
    await page.route('**/api/integrations/gcp/tenant-service-account', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ email: tenantEmail }),
      }),
    )

    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Google Cloud', { exact: true }).fill(displayName)
    await dialog.getByRole('radio', { name: 'キーレス（推奨）' }).check()
    await expect(dialog.getByTestId('gcp-tenant-service-account')).toHaveText(tenantEmail)
    await dialog.getByLabel('Project ID').fill('e2e-keyless-project')
    await dialog.getByRole('button', { name: '接続する' }).click()

    // 作成後はすぐ閉じず、残りのセットアップ手順（ロール付与 → スキャン）を表示する
    const guide = dialog.getByTestId('gcp-keyless-setup-guide')
    await expect(guide.getByText('接続を作成しました', { exact: false })).toBeVisible()
    await expect(guide.getByTestId('gcp-tenant-service-account')).toHaveText(tenantEmail)
    // 付与先はスキャン範囲で入力した Project ID を示す
    await expect(guide.getByText('プロジェクト「e2e-keyless-project」の IAM', { exact: false })).toBeVisible()
    await expect(guide.getByText('roles/iam.serviceAccountViewer')).toBeVisible()
    await expect(guide.getByText('「スキャン実行」をクリックする', { exact: false })).toBeVisible()

    // ヘッダーの × ボタン（aria-label: 閉じる）と重複するため、ガイド内のボタンに絞る
    await guide.getByRole('button', { name: '閉じる' }).click()

    await expect(integrationRow(page, displayName)).toBeVisible()
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')
    await expect(settingRow(page, '認証方式')).toContainText('キーレス')

    await disconnectFromDetail(page, displayName)
  })

  test('スキャン範囲を選ぶまでは作成できない', async ({ page }) => {
    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    const submit = dialog.getByRole('button', { name: '接続する' })
    // 認証方式が未選択の間は送信できない
    await expect(submit).toBeDisabled()

    await selectGCPKeyMethod(dialog)
    // 方式を選んでもスキャン範囲の ID が空なら送信できない
    await expect(submit).toBeDisabled()

    await dialog.getByLabel('Project ID').fill('e2e-project')
    await expect(submit).toBeEnabled()
  })

  test('Cloudflare インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('Cloudflare-E2E')

    await page.goto('/integrations')
    await connectCloudflareIntegration(page, displayName)

    // Account ID が一覧の要約と詳細の接続設定に出る
    await expect(integrationRow(page, displayName)).toContainText('Account ID 0123456789abcdef0123456789abcdef')
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, 'Account ID')).toContainText('0123456789abcdef0123456789abcdef')

    await disconnectFromDetail(page, displayName)
  })

  test('形式が不正な Cloudflare API トークンはエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('Cloudflare-E2E-Invalid')

    await page.goto('/integrations')
    await openCloudflareConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Cloudflare', { exact: true }).fill(displayName)
    await dialog
      .getByPlaceholder('Cloudflare ダッシュボードで発行した API トークン')
      .fill('broken token with spaces')
    await dialog
      .getByPlaceholder('0123456789abcdef0123456789abcdef', { exact: true })
      .fill('0123456789abcdef0123456789abcdef')
    await dialog.getByRole('button', { name: '接続する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('API トークンの形式が正しくありません', { exact: false })).toBeVisible()

    // 壊れたトークンで作成されていないことをサーバーから取得し直した一覧で確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('Claude インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('Claude-E2E')

    await page.goto('/integrations')
    await connectAnthropicIntegration(page, displayName)

    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')

    await disconnectFromDetail(page, displayName)
  })

  test('キーレスで Claude インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('Claude-E2E-Keyless')
    const tenant = E2E_GCP_TENANT_SERVICE_ACCOUNT
    // テナント SA の発行は GCP の IAM API を呼ぶため、E2E ではレスポンスをモックする
    await page.route('**/api/integrations/gcp/tenant-service-account', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ email: tenant.email, uniqueId: tenant.uniqueId }),
      }),
    )

    await page.goto('/integrations')
    await openAnthropicConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Claude', { exact: true }).fill(displayName)
    await expect(dialog.getByRole('button', { name: '接続する' })).toBeDisabled()
    await dialog.getByRole('radio', { name: 'キーレス（推奨）' }).check()

    // Claude Console のルールに設定する値が表示される
    await expect(dialog.getByTestId('anthropic-rule-issuer')).toHaveText('https://accounts.google.com')
    await expect(dialog.getByTestId('anthropic-rule-audience')).toHaveText('https://api.anthropic.com')
    await expect(dialog.getByTestId('anthropic-rule-sub')).toHaveText(tenant.uniqueId)
    await expect(dialog.getByTestId('anthropic-rule-email')).toHaveText(tenant.email)
    // キーの入力欄は出ない（キーを預からない方式のため）
    await expect(dialog.getByPlaceholder('sk-ant-admin01-...')).toBeHidden()

    // 形式の誤りは項目ごとのエラーになる
    await dialog.getByLabel('Organization ID').fill('my-org')
    await dialog.getByLabel('ルール ID').fill('fdrl_01AbCdEfGhIjKlMnOpQrStUv')
    await dialog.getByRole('button', { name: '接続する' }).click()
    await expect(dialog.getByText('Organization ID の形式が正しくありません', { exact: false })).toBeVisible()

    await dialog.getByLabel('Organization ID').fill('12345678-90ab-cdef-1234-567890abcdef')
    await dialog.getByRole('button', { name: '接続する' }).click()

    await expect(integrationRow(page, displayName)).toContainText('キーレス')
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証方式')).toContainText('キーレス')
    await expect(settingRow(page, 'Organization ID')).toContainText('12345678-90ab-cdef-1234-567890abcdef')
    await expect(settingRow(page, 'ルール ID')).toContainText('fdrl_01AbCdEfGhIjKlMnOpQrStUv')
    await expect(settingRow(page, 'Service Account')).toContainText(tenant.email)

    // 失効するキーがないため、代わりにルールのアーカイブを案内する
    await page.getByTestId('integration-disconnect-section').getByRole('button', { name: '切断する' }).click()
    await expect(page.getByRole('dialog').getByText('ルールのアーカイブ', { exact: false })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'キャンセル' }).click()

    await disconnectFromDetail(page, displayName)
  })

  test('通常の API キーを Claude の Admin API Key として貼り付けるとエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('Claude-E2E-Invalid')

    await page.goto('/integrations')
    await openAnthropicConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Claude', { exact: true }).fill(displayName)
    await dialog.getByRole('radio', { name: 'Admin API Key' }).check()
    await dialog.getByPlaceholder('sk-ant-admin01-...').fill(`sk-ant-api03-${'A'.repeat(60)}`)
    await dialog.getByRole('button', { name: '接続する' }).click()

    // ダイアログ内に原因別のエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('通常の API キー（sk-ant-api…）は使用できません')).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('OpenAI インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('OpenAI-E2E')

    await page.goto('/integrations')
    await openOpenAIConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('OpenAI', { exact: true }).fill(displayName)
    // インテグレーション作成時は外部 API を呼ばないため、形式が正しいキーであればよい
    await dialog.getByLabel('Admin API Key').fill(`sk-admin-${'A'.repeat(60)}`)
    await dialog.getByRole('button', { name: '接続する' }).click()

    const row = integrationRow(page, displayName)
    await expect(row).toBeVisible()
    await expect(row).not.toContainText('認証情報未設定')

    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')

    await disconnectFromDetail(page, displayName)
  })

  test('通常の API キーを OpenAI の Admin API Key として貼り付けるとエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('OpenAI-E2E-Invalid')

    await page.goto('/integrations')
    await openOpenAIConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('OpenAI', { exact: true }).fill(displayName)
    await dialog.getByLabel('Admin API Key').fill(`sk-proj-${'A'.repeat(60)}`)
    await dialog.getByRole('button', { name: '接続する' }).click()

    await expect(dialog.getByText('通常の API キー（sk-proj-… など）は使用できません')).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('Devin インテグレーションを組織指定で接続し、Enterprise 全体に切り替えて切断できる', async ({ page }) => {
    const displayName = uniqueName('Devin-E2E')
    const apiKey = `cog_${'A'.repeat(40)}`

    await page.goto('/integrations')
    await openDevinConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Devin', { exact: true }).fill(displayName)
    // インテグレーション作成時は外部 API を呼ばないため、形式が正しいキーであればよい
    await dialog.getByPlaceholder('cog_...').fill(apiKey)
    await dialog.getByLabel('Organization ID').fill('org-abc123def456')
    await dialog.getByRole('button', { name: '接続する' }).click()

    const row = integrationRow(page, displayName)
    await expect(row).toContainText('Organization ID org-abc123def456')
    await expect(row).not.toContainText('認証情報未設定')

    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')
    await expect(settingRow(page, 'スキャン範囲')).toContainText('org-abc123def456')

    // 範囲を切り替えても、前の Organization ID が表示に残らない
    await settingRow(page, '認証情報').getByRole('button', { name: '更新する' }).click()
    await dialog.getByPlaceholder('cog_...').fill(apiKey)
    await dialog.getByRole('radio', { name: 'Enterprise 全体' }).check()
    await expect(dialog.getByLabel('Organization ID')).toBeHidden()
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(settingRow(page, 'スキャン範囲')).toContainText('Enterprise 全体')

    await disconnectFromDetail(page, displayName)
  })

  test('旧形式の Devin API キーを貼り付けるとエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('Devin-E2E-Invalid')

    await page.goto('/integrations')
    await openDevinConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Devin', { exact: true }).fill(displayName)
    await dialog.getByPlaceholder('cog_...').fill(`apk_${'A'.repeat(40)}`)
    await dialog.getByLabel('Organization ID').fill('org-abc123def456')
    await dialog.getByRole('button', { name: '接続する' }).click()

    await expect(dialog.getByText('旧形式の API キー（apk_…）は使用できません', { exact: false })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('1Password インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E')

    await page.goto('/integrations')
    await connectOnePasswordIntegration(page, displayName)

    // 同期タグ（未入力なら既定値 seiton）が一覧の要約と詳細の接続設定に出る
    await expect(integrationRow(page, displayName)).toContainText('同期タグ seiton')
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '同期タグ')).toContainText('seiton')
    // 日常操作（同期対象の管理・スキャン実行）は詳細ページのヘッダーに置かれる
    await expect(page.getByRole('button', { name: '同期対象を管理する' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'スキャン実行' })).toBeVisible()

    await disconnectFromDetail(page, displayName)
  })

  test('形式が不正な 1Password Service Account トークンはエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E-Invalid')

    await page.goto('/integrations')
    await openOnePasswordConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('1Password', { exact: true }).fill(displayName)
    // ops_ プレフィックスのない値は形式エラー
    await dialog.getByPlaceholder('ops_...').fill('not-a-service-account-token')
    await dialog.getByRole('button', { name: '接続する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(
      dialog.getByText('Service Account トークンの形式が正しくありません', { exact: false }),
    ).toBeVisible()

    // 壊れたトークンで作成されていないことをサーバーから取得し直した一覧で確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('1Password の同期対象管理ダイアログで接続設定を変更できる', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E-Config')

    await page.goto('/integrations')
    await connectOnePasswordIntegration(page, displayName)

    await openIntegrationDetail(page, displayName)
    await page.getByRole('button', { name: '同期対象を管理する' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('同期対象を管理')).toBeVisible()
    // まだスキャンしていないため、候補なしの案内が表示される
    await expect(dialog.getByText('同期候補はありません', { exact: false })).toBeVisible()
    await expect(dialog.getByText('同期中のアイテムはありません', { exact: false })).toBeVisible()

    // 同期タグを変更して保存する
    await dialog.getByLabel('同期タグ').fill('nhi-audit')
    await dialog.getByRole('button', { name: '接続設定を保存する' }).click()
    await expect(dialog.getByText('接続設定を保存しました')).toBeVisible()
    await dialog.getByRole('button', { name: '閉じる' }).click()

    // 接続設定の表示が新しいタグに追随する
    await expect(settingRow(page, '同期タグ')).toContainText('nhi-audit')

    await disconnectFromDetail(page, displayName)
  })

  test('オーナーチームと管理者を読み取るラベルを設定し、空にして解除できる', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E-Labels')

    await page.goto('/integrations')
    await connectOnePasswordIntegration(page, displayName)
    await openIntegrationDetail(page, displayName)

    const teamRow = settingRow(page, 'チームのラベル')
    const adminRow = settingRow(page, '管理者のラベル')
    const dialog = page.getByRole('dialog')
    await teamRow.getByRole('button', { name: '変更する' }).click()
    await expect(dialog.getByRole('link', { name: 'ラベルの付け方を見る' })).toHaveAttribute(
      'href',
      '/docs/integrations/owner-labels',
    )
    // 未設定なら既定のキーが入っている
    await expect(dialog.getByLabel('チームのラベル')).toHaveValue('seiton-team')
    await expect(dialog.getByLabel('管理者のラベル')).toHaveValue('seiton-owner')
    await dialog.getByLabel('チームのラベル').fill('squad')
    await dialog.getByLabel('管理者のラベル').fill('maintainer')
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(teamRow).toContainText('squad')
    await expect(adminRow).toContainText('maintainer')
    // ほかの接続設定は変わらない
    await expect(settingRow(page, '同期タグ')).toContainText('seiton')

    await teamRow.getByRole('button', { name: '変更する' }).click()
    await dialog.getByLabel('チームのラベル').clear()
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(teamRow).toContainText('—')
    // 意図して空にした項目には、既定のキーを入れ直さない
    await teamRow.getByRole('button', { name: '変更する' }).click()
    await expect(dialog.getByLabel('チームのラベル')).toHaveValue('')
    await dialog.getByRole('button', { name: 'キャンセル' }).click()
    await expect(adminRow).toContainText('maintainer')

    await disconnectFromDetail(page, displayName)
  })

  test('スキャン実行の完了をポーリングで検知し、ボタンが元に戻る', async ({ page }) => {
    const displayName = uniqueName('ScanPollOk')
    const { integrationId } = await seedIntegrationOnly(displayName)

    await page.goto('/integrations')
    const row = integrationRow(page, displayName)
    await row.getByRole('button', { name: 'スキャン実行' }).click()
    // ジョブ投入後は完了までボタンが押せない
    await expect(row.getByRole('button', { name: 'スキャン中...' })).toBeDisabled()

    // worker の完了（lastScannedAt の更新）を模すと、ポーリングが検知してボタンが戻る
    await simulateScanCompletion(integrationId, { result: 'success' })
    await expect(row.getByRole('button', { name: 'スキャン実行' })).toBeEnabled({ timeout: 15_000 })
    await expect(row).not.toContainText('スキャンに失敗しました')
  })

  test('スキャンの失敗をポーリングで検知し、エラーを表示する', async ({ page }) => {
    const displayName = uniqueName('ScanPollNg')
    const { integrationId } = await seedIntegrationOnly(displayName)

    await page.goto('/integrations')
    const row = integrationRow(page, displayName)
    await row.getByRole('button', { name: 'スキャン実行' }).click()
    await expect(row.getByRole('button', { name: 'スキャン中...' })).toBeDisabled()

    // updatedAt だけ進んで lastScannedAt が変わらない = 失敗。lastError が行に表示される
    await simulateScanCompletion(integrationId, { result: 'failed', errorMessage: 'GitHub App の認証に失敗しました（E2E）' })
    await expect(row.getByText('GitHub App の認証に失敗しました（E2E）')).toBeVisible({ timeout: 15_000 })
    await expect(row.getByRole('button', { name: 'スキャン実行' })).toBeEnabled()
  })

  test('接続済みインテグレーションの名称を変更できる', async ({ page }) => {
    const otherDisplayName = uniqueName('GitHub-Other')
    const displayName = uniqueName('GitHub-Rename')
    const renamedDisplayName = uniqueName('GitHub-Renamed')

    await page.goto('/integrations')
    // 他の接続に影響しないことを確認するため、複数ある状態で操作する
    await connectGitHubIntegration(page, displayName)
    await connectGitHubIntegration(page, otherDisplayName)

    await openIntegrationDetail(page, displayName)
    await settingRow(page, '表示名').getByRole('button', { name: '変更する' }).click()

    const renameDialog = page.getByRole('dialog')
    await expect(renameDialog.getByText('表示名を変更')).toBeVisible()
    // 現在の名前が初期値として入っている
    await expect(renameDialog.getByLabel('表示名')).toHaveValue(displayName)

    await renameDialog.getByLabel('表示名').fill(renamedDisplayName)
    await renameDialog.getByRole('button', { name: '保存する' }).click()

    // 詳細のヘッダーと表示名が新しい名前に置き換わり、認証情報はそのまま残る
    await expect(page.getByRole('heading', { name: renamedDisplayName })).toBeVisible()
    await expect(settingRow(page, '表示名')).toContainText(renamedDisplayName)
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')

    // 一覧も新しい名前の行に置き換わり、他の行は変更されない
    await page.goto('/integrations')
    await expect(integrationRow(page, renamedDisplayName)).toBeVisible()
    await expect(integrationRow(page, displayName)).toBeHidden()
    await expect(integrationRow(page, otherDisplayName)).toBeVisible()

    await disconnectIntegration(page, renamedDisplayName)
    await disconnectIntegration(page, otherDisplayName)
  })

  test('接続すると預けた認証情報がインベントリに自動登録され、接続中はロックされる', async ({ page }) => {
    const displayName = uniqueName('GitHub-SelfInv')

    await page.goto('/integrations')
    await connectGitHubIntegration(page, displayName)

    // 管理 Credential が自動生成され、詳細ページの認証情報の項目から辿れる
    await openIntegrationDetail(page, displayName)
    const inventoryLink = settingRow(page, '認証情報').getByRole('link', { name: 'インベントリで見る' })
    await expect(inventoryLink).toBeVisible()
    await inventoryLink.click()

    // Credential 詳細: seiton 管理バッジが付き、接続中は削除できない
    await expect(page).toHaveURL(/\/inventory\/credentials\/[\w-]+$/)
    // 詳細ページは dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
    await expect(page.getByText('seiton 管理').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeDisabled()

    // seiton への格納事実を表す Location（サービス名 seiton）が紐付いている。
    // アプリ名も "seiton" のため、セクション内に絞って探す
    const linkedLocations = page.getByTestId('linked-locations-section')
    await expect(linkedLocations.getByText(/^seiton \/ integrations\//)).toBeVisible()
    const credentialUrl = page.url()

    // システムノートが自動生成され、管理メンバーがいる間はアーカイブ・削除できない
    await page.goto('/notes')
    await page.getByLabel('ノートを検索').fill('seiton インテグレーション認証情報')
    await page.getByRole('link', { name: /seiton インテグレーション認証情報/ }).first().click()
    // ノート詳細は dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
    await expect(page).toHaveURL(/\/notes\/[\w-]+$/, { timeout: 30_000 })
    await expect(page.getByRole('heading', { name: /seiton インテグレーション認証情報/ })).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeDisabled()
    await expect(page.getByRole('button', { name: '削除する' })).toBeDisabled()

    // 管理 Credential の「ノートから外す」は非表示にはせず、押せない状態で表示し、
    // ホバー時の説明をツールチップ（disabled なボタンでも出るよう外側の span）に持たせる。
    // 切断済み（通常化した）Credential も同じノートに残るため、管理バッジのある行に絞る
    const managedRow = page
      .getByTestId('note-credentials-section')
      .getByRole('row')
      .filter({ hasText: 'seiton 管理' })
      .first()
    const removeButton = managedRow.getByRole('button', { name: 'ノートから外す' })
    await expect(removeButton).toBeVisible()
    await expect(removeButton).toBeDisabled()
    await expect(managedRow.getByTitle('手動で連携を解除できません')).toBeVisible()

    // 切断すると Location は解消され、Credential は通常化して棚卸し対象に残る
    await disconnectIntegration(page, displayName)
    await page.goto(credentialUrl)
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeEnabled({
      timeout: 30_000,
    })
    await expect(
      page.getByTestId('linked-locations-section').getByText('紐付けされた Location はありません。'),
    ).toBeVisible()
  })

  test('AWS インテグレーションをロール ARN で接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E')

    await page.goto('/integrations')
    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Secrets Manager / IAM Access Key をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('AWS を接続')).toBeVisible()
    await dialog.getByPlaceholder('AWS', { exact: true }).fill(displayName)
    await dialog
      .getByPlaceholder('arn:aws:iam::123456789012:role/seiton-scanner')
      .fill('arn:aws:iam::123456789012:role/seiton-e2e-scanner')
    // ロールを作る前に信頼ポリシーへ設定できるよう、接続前から自組織の値が表示される
    await expect(dialog.getByTestId('aws-external-id')).toHaveText(E2E_ORG.id)
    await dialog.getByRole('radio', { name: 'リージョンを指定' }).check()
    await dialog.getByLabel('スキャンするリージョン').fill('ap-northeast-1')
    await dialog.getByRole('button', { name: '接続する' }).click()

    // キーを預からないため、一覧の要約にはロール連携である旨とリージョンが出る
    const row = integrationRow(page, displayName)
    await expect(row).toContainText('IAM ロール連携')
    await expect(row).toContainText('ap-northeast-1')

    // 詳細でも認証情報の状態ではなくロール連携である旨と接続設定が表示される
    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, '認証情報')).toContainText('IAM ロール連携（認証キーの預かりなし）')
    await expect(settingRow(page, 'IAM ロール ARN')).toContainText(
      'arn:aws:iam::123456789012:role/seiton-e2e-scanner',
    )
    await expect(settingRow(page, 'リージョン')).toContainText('ap-northeast-1')
    await expect(settingRow(page, 'ExternalId')).toContainText(E2E_ORG.id)
    // 認証情報の設定ボタンは表示されない
    await expect(settingRow(page, '認証情報').getByRole('button')).toHaveCount(0)

    await disconnectFromDetail(page, displayName)
  })

  test('AWS の接続設定を後から編集できる', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-Edit')

    await page.goto('/integrations')
    await connectAWSIntegration(page, displayName, {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-before',
      region: 'ap-northeast-1',
    })

    await openIntegrationDetail(page, displayName)
    await settingRow(page, 'IAM ロール ARN').getByRole('button', { name: '編集する' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('接続設定を編集')).toBeVisible()
    // 非秘密の値なので現在の設定が初期表示される
    await expect(dialog.getByLabel('IAM ロール ARN')).toHaveValue('arn:aws:iam::123456789012:role/seiton-before')
    await expect(dialog.getByLabel('スキャンするリージョン')).toHaveValue('ap-northeast-1')
    await expect(dialog.getByTestId('aws-external-id')).toHaveText(E2E_ORG.id)

    await dialog.getByLabel('IAM ロール ARN').fill('arn:aws:iam::123456789012:role/seiton-after')
    await dialog.getByLabel('スキャンするリージョン').fill('us-east-1\neu-west-1')
    await dialog.getByRole('button', { name: '保存する' }).click()

    await expect(settingRow(page, 'IAM ロール ARN')).toContainText('arn:aws:iam::123456789012:role/seiton-after')
    await expect(settingRow(page, 'リージョン')).toContainText('us-east-1, eu-west-1')

    // 開き直しても 1 行に 1 つで表示される
    await settingRow(page, 'IAM ロール ARN').getByRole('button', { name: '編集する' }).click()
    await expect(dialog.getByLabel('スキャンするリージョン')).toHaveValue('us-east-1\neu-west-1')
    await dialog.getByRole('button', { name: 'キャンセル' }).click()

    await disconnectFromDetail(page, displayName)
  })

  test('AWS のすべてのリージョンをスキャンする設定で接続し、リージョンの指定に切り替えられる', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-AllRegions')

    await page.goto('/integrations')
    await connectAWSIntegration(page, displayName, { roleArn: 'arn:aws:iam::123456789012:role/seiton-all' })
    await expect(integrationRow(page, displayName)).toContainText('すべてのリージョン')

    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, 'リージョン')).toContainText('すべてのリージョン')

    await settingRow(page, 'IAM ロール ARN').getByRole('button', { name: '編集する' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('radio', { name: 'すべてのリージョン' })).toBeChecked()
    await dialog.getByRole('radio', { name: 'リージョンを指定' }).check()
    await dialog.getByLabel('スキャンするリージョン').fill('ap-northeast-1')
    await dialog.getByRole('button', { name: '保存する' }).click()

    await expect(settingRow(page, 'リージョン')).toContainText('ap-northeast-1')

    await disconnectFromDetail(page, displayName)
  })

  test('AWS の接続設定の編集中にスキャンが完了しても、入力した内容が消えない', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-EditWhileScanning')

    await page.goto('/integrations')
    await connectAWSIntegration(page, displayName, {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-before',
      region: 'ap-northeast-1',
    })
    await openIntegrationDetail(page, displayName)
    const integrationId = new URL(page.url()).pathname.split('/').at(-1) ?? ''

    await expect(page.getByText('未スキャン')).toBeVisible()
    await page.getByRole('button', { name: 'スキャン実行' }).click()
    await expect(page.getByRole('button', { name: 'スキャン中...' })).toBeDisabled()

    await settingRow(page, 'IAM ロール ARN').getByRole('button', { name: '編集する' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('スキャンするリージョン').fill('eu-west-1')

    // 完了を検知すると画面が再取得され、スキャンの状態が新しくなる
    await simulateScanCompletion(integrationId, { result: 'success' })
    await expect(page.getByText('未スキャン')).toHaveCount(0, { timeout: 15_000 })

    await expect(dialog.getByLabel('スキャンするリージョン')).toHaveValue('eu-west-1')
    // simulateScanCompletion は投入済みのジョブを残すため、ここでは切断できない（スキャン中の切断は拒否される）
  })

  test('接続設定の編集で不正なロール ARN は保存できない', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-EditInvalid')

    await page.goto('/integrations')
    await connectAWSIntegration(page, displayName, {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-keep',
      region: 'ap-northeast-1',
    })

    await openIntegrationDetail(page, displayName)
    await settingRow(page, 'IAM ロール ARN').getByRole('button', { name: '編集する' }).click()

    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('IAM ロール ARN').fill('not-an-arn')
    await dialog.getByRole('button', { name: '保存する' }).click()

    await expect(dialog.getByText('AWS の接続設定が不正です', { exact: false })).toBeVisible()

    // 元の値が保持されている
    await page.reload()
    await expect(settingRow(page, 'IAM ロール ARN')).toContainText('arn:aws:iam::123456789012:role/seiton-keep')

    await disconnectFromDetail(page, displayName)
  })

  test('不正なロール ARN では AWS インテグレーションを作成できない', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-Invalid')

    await page.goto('/integrations')
    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Secrets Manager / IAM Access Key をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('AWS を接続')).toBeVisible()
    await dialog.getByPlaceholder('AWS', { exact: true }).fill(displayName)
    await dialog
      .getByPlaceholder('arn:aws:iam::123456789012:role/seiton-scanner')
      .fill('not-a-role-arn')
    await dialog.getByRole('radio', { name: 'リージョンを指定' }).check()
    await dialog.getByLabel('スキャンするリージョン').fill('ap-northeast-1')
    await dialog.getByRole('button', { name: '接続する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('AWS の接続設定が不正です', { exact: false })).toBeVisible()

    // 再読み込みしてもインテグレーションが作られていないことを確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(integrationRow(page, displayName)).toHaveCount(0)
  })

  test('設定済みの認証情報を上書きできる（既存の値は表示されない）', async ({ page }) => {
    const displayName = uniqueName('GitHub-CredUpdate')

    await page.goto('/integrations')
    await connectGitHubIntegration(page, displayName, { appId: '11111', installationId: '222' })

    await openIntegrationDetail(page, displayName)
    await expect(settingRow(page, 'App ID')).toContainText('11111')

    await settingRow(page, '認証情報').getByRole('button', { name: '更新する' }).click()

    const credentialDialog = page.getByRole('dialog')
    await expect(credentialDialog.getByText('認証情報を更新')).toBeVisible()
    // 保存済みの認証情報は如何なる経路でも参照できないため、フォームは常に空で開く
    await expect(credentialDialog.getByPlaceholder('123456', { exact: true })).toHaveValue('')
    await expect(credentialDialog.getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')).toHaveValue('')
    await expect(credentialDialog.getByPlaceholder('12345678', { exact: true })).toHaveValue('')

    await credentialDialog.getByPlaceholder('123456', { exact: true }).fill('99999')
    await credentialDialog
      .getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')
      .fill(generateTestPrivateKey())
    await credentialDialog.getByPlaceholder('12345678', { exact: true }).fill('888')
    await credentialDialog.getByRole('button', { name: '保存する' }).click()

    // 上書き後は表示情報も新しい認証情報の内容に更新される
    await expect(settingRow(page, 'App ID')).toContainText('99999')
    await expect(settingRow(page, 'Installation ID')).toContainText('888')
    await expect(settingRow(page, '認証情報')).toContainText('設定済み')

    await disconnectFromDetail(page, displayName)
  })
})

async function connectAWSIntegration(
  page: Page,
  displayName: string,
  config: { roleArn: string; region?: string },
) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'Secrets Manager / IAM Access Key をスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('AWS を接続')).toBeVisible()
  await dialog.getByPlaceholder('AWS', { exact: true }).fill(displayName)
  await dialog.getByPlaceholder('arn:aws:iam::123456789012:role/seiton-scanner').fill(config.roleArn)
  // 既定は「すべてのリージョン」
  await expect(dialog.getByRole('radio', { name: 'すべてのリージョン' })).toBeChecked()
  if (config.region) {
    await dialog.getByRole('radio', { name: 'リージョンを指定' }).check()
    await dialog.getByLabel('スキャンするリージョン').fill(config.region)
  }
  await dialog.getByRole('button', { name: '接続する' }).click()

  await expect(integrationRow(page, displayName)).toBeVisible()
}

async function connectGitHubIntegration(
  page: Page,
  displayName: string,
  credential: { appId?: string; installationId?: string; privateKey?: string } = {},
) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'Actions Secrets / Organization Secrets をスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('GitHub を接続')).toBeVisible()
  await dialog.getByPlaceholder('GitHub', { exact: true }).fill(displayName)
  await dialog.getByPlaceholder('123456', { exact: true }).fill(credential.appId ?? '12345')
  await dialog
    .getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')
    .fill(credential.privateKey ?? generateTestPrivateKey())
  await dialog
    .getByPlaceholder('12345678', { exact: true })
    .fill(credential.installationId ?? '678')
  await dialog.getByRole('button', { name: '接続する' }).click()

  const row = integrationRow(page, displayName)
  await expect(row).toBeVisible()
  // 認証情報が credentials DB に保存されたこと（未設定の警告が出ないこと）まで確認する
  await expect(row).not.toContainText('認証情報未設定')
}

/** 一覧の行。行全体が詳細ページへのリンクになっている */
function integrationRow(page: Page, displayName: string): Locator {
  return page.getByTestId('integration-row').filter({ hasText: displayName })
}

/**
 * 詳細ページの「接続設定」の項目（項目名で特定し、値や操作ボタンをその中から探す）。
 * 項目名は <dt>（role=term）だが、term は内容からアクセシブルネームを取らないため
 * getByRole ではなく項目名の完全一致テキストで絞り込む
 */
function settingRow(page: Page, label: string): Locator {
  return page
    .getByTestId('integration-settings-section')
    .getByTestId('integration-setting-row')
    .filter({ has: page.getByText(label, { exact: true }) })
}

/** 一覧の行から詳細ページを開く */
async function openIntegrationDetail(page: Page, displayName: string) {
  await integrationRow(page, displayName).getByRole('link', { name: displayName }).click()
  // 詳細ページは dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible({ timeout: 30_000 })
}

/** 開いている詳細ページから切断し、一覧に戻って行が消えたことを確認する */
async function disconnectFromDetail(page: Page, displayName: string) {
  await page
    .getByTestId('integration-disconnect-section')
    .getByRole('button', { name: '切断する' })
    .click()
  const deleteDialog = page.getByRole('dialog')
  await expect(deleteDialog.getByText('インテグレーションの切断')).toBeVisible()
  await deleteDialog.getByRole('button', { name: '切断する' }).click()
  await expect(page).toHaveURL(/\/integrations$/)
  await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
  await expect(integrationRow(page, displayName)).toBeHidden()
}

/** 一覧から詳細ページを開いて切断する */
async function disconnectIntegration(page: Page, displayName: string) {
  await page.goto('/integrations')
  await openIntegrationDetail(page, displayName)
  await disconnectFromDetail(page, displayName)
}

async function connectCloudflareIntegration(page: Page, displayName: string) {
  await openCloudflareConnectDialog(page)

  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('Cloudflare', { exact: true }).fill(displayName)
  // インテグレーション作成時は外部 API を呼ばないため、形式が正しいトークンであればよい
  await dialog
    .getByPlaceholder('Cloudflare ダッシュボードで発行した API トークン')
    .fill('AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_Ab')
  await dialog
    .getByPlaceholder('0123456789abcdef0123456789abcdef', { exact: true })
    .fill('0123456789abcdef0123456789abcdef')
  await dialog.getByRole('button', { name: '接続する' }).click()

  const row = integrationRow(page, displayName)
  await expect(row).toBeVisible()
  // 認証情報が credentials DB に保存されたこと（未設定の警告が出ないこと）まで確認する
  await expect(row).not.toContainText('認証情報未設定')
}

async function openCloudflareConnectDialog(page: Page) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'Workers Secrets / Account API Token をスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Cloudflare を接続')).toBeVisible()
}

async function connectAnthropicIntegration(page: Page, displayName: string) {
  await openAnthropicConnectDialog(page)

  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('Claude', { exact: true }).fill(displayName)
  await dialog.getByRole('radio', { name: 'Admin API Key' }).check()
  // Admin API Key の最高権限であることの警告が出る
  await expect(dialog.getByText('最高権限級のキー', { exact: false })).toBeVisible()
  // インテグレーション作成時は外部 API を呼ばないため、形式が正しいキーであればよい
  await dialog.getByPlaceholder('sk-ant-admin01-...').fill(`sk-ant-admin01-${'A'.repeat(60)}`)
  await dialog.getByRole('button', { name: '接続する' }).click()

  const row = integrationRow(page, displayName)
  await expect(row).toBeVisible()
  // 認証情報が credentials DB に保存されたこと（未設定の警告が出ないこと）まで確認する
  await expect(row).not.toContainText('認証情報未設定')
}

async function openAnthropicConnectDialog(page: Page) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'Claude Console の API キーをスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Claude を接続')).toBeVisible()
}

async function openOpenAIConnectDialog(page: Page) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'プロジェクトの API キー / Admin API Key をスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('OpenAI を接続')).toBeVisible()
}

async function openDevinConnectDialog(page: Page) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'Devin の Secrets / Service User API Key をスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  await expect(page.getByRole('dialog').getByText('Devin を接続')).toBeVisible()
}

async function connectOnePasswordIntegration(page: Page, displayName: string) {
  await openOnePasswordConnectDialog(page)

  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('1Password', { exact: true }).fill(displayName)
  // インテグレーション作成時は外部 API を呼ばないため、形式が正しいトークンであればよい
  await dialog.getByPlaceholder('ops_...').fill(`ops_${'A'.repeat(40)}`)
  await dialog.getByRole('button', { name: '接続する' }).click()

  const row = integrationRow(page, displayName)
  await expect(row).toBeVisible()
  // 認証情報が credentials DB に保存されたこと（未設定の警告が出ないこと）まで確認する
  await expect(row).not.toContainText('認証情報未設定')
}

async function openOnePasswordConnectDialog(page: Page) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: '同期タグを付けた Vault アイテムをスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1Password を接続')).toBeVisible()
}

/** 認証方式で「サービスアカウントキー」を選ぶ（キー入力欄はこの後に現れる） */
async function selectGCPKeyMethod(dialog: Locator) {
  await dialog.getByRole('radio', { name: 'サービスアカウントキー' }).check()
  await expect(dialog.getByPlaceholder('{"type":"service_account"', { exact: false })).toBeVisible()
}

/** スキャン範囲で「組織全体」を選び、組織 ID を入力する */
async function selectGCPOrganizationScope(dialog: Locator, organizationId: string) {
  await dialog.getByRole('group', { name: 'スキャン範囲' }).getByRole('radio', { name: '組織全体' }).check()
  await dialog.getByLabel('Organization ID').fill(organizationId)
}

async function openGCPConnectDialog(page: Page) {
  await page
    .getByTestId('available-integration')
    .filter({ hasText: 'サービスアカウントキー / IAM をスキャン' })
    .getByRole('button', { name: '接続する' })
    .click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Google Cloud を接続')).toBeVisible()
}
