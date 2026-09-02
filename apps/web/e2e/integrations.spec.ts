import { generateKeyPairSync } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { uniqueName } from './helpers'
import { E2E_GCP_TENANT_SERVICE_ACCOUNT } from './env'

// GitHub からダウンロードできる .pem と同じ PKCS#1 形式のテスト用鍵
// （インテグレーション作成時は外部 API を呼ばないため、パース可能な鍵であればよい）
function generateTestPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
}

// Google Cloud のサービスアカウントキー JSON（private_key は PKCS#8）
function buildServiceAccountKeyJson(privateKeyPem: string): string {
  return JSON.stringify({
    type: 'service_account',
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

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card).toBeVisible()

    await disconnectIntegration(page, card)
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
    await expect(dialog.getByText('秘密鍵の本文が壊れています', { exact: false })).toBeVisible()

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
    await connectGitHubIntegration(page, displayName, { privateKey: mangledKey })

    // 修復されて保存され、認証情報設定済みとして表示される
    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    // 後始末: 作成したインテグレーションを切断
    await disconnectIntegration(page, card)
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
    await dialog.getByRole('button', { name: '作成する' }).click()

    await expect(dialog.getByText('private_key', { exact: false })).toBeVisible()

    // 壊れた鍵で作成されていないことをサーバーから取得し直した一覧で確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    ).toHaveCount(0)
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
    await dialog.getByRole('button', { name: '作成する' }).click()

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    await disconnectIntegration(page, card)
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
    await dialog.getByRole('button', { name: '作成する' }).click()

    // 作成後はすぐ閉じず、残りのセットアップ手順（ロール付与 → スキャン）を表示する
    const guide = dialog.getByTestId('gcp-keyless-setup-guide')
    await expect(guide.getByText('接続を作成しました', { exact: false })).toBeVisible()
    await expect(guide.getByTestId('gcp-tenant-service-account')).toHaveText(tenantEmail)
    // 付与先はスキャン範囲で入力した Project ID を示す
    await expect(guide.getByText('プロジェクト「e2e-keyless-project」の IAM', { exact: false })).toBeVisible()
    await expect(guide.getByText('roles/iam.serviceAccountViewer')).toBeVisible()
    await expect(guide.getByText('「スキャン」を実行する', { exact: false })).toBeVisible()

    // ヘッダーの × ボタン（aria-label: 閉じる）と重複するため、ガイド内のボタンに絞る
    await guide.getByRole('button', { name: '閉じる' }).click()

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    await disconnectIntegration(page, card)
  })

  test('スキャン範囲を選ぶまでは作成できない', async ({ page }) => {
    await page.goto('/integrations')
    await openGCPConnectDialog(page)

    const dialog = page.getByRole('dialog')
    const submit = dialog.getByRole('button', { name: '作成する' })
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

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card).toBeVisible()
    // Account ID が表示情報としてカードに出る
    await expect(card.getByText('Account ID:')).toBeVisible()

    await disconnectIntegration(page, card)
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
    await dialog.getByRole('button', { name: '作成する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('API トークンの形式が正しくありません', { exact: false })).toBeVisible()

    // 壊れたトークンで作成されていないことをサーバーから取得し直した一覧で確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    ).toHaveCount(0)
  })

  test('Claude インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('Claude-E2E')

    await page.goto('/integrations')
    await connectAnthropicIntegration(page, displayName)

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card).toBeVisible()

    await disconnectIntegration(page, card)
  })

  test('通常の API キーを Claude の Admin API Key として貼り付けるとエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('Claude-E2E-Invalid')

    await page.goto('/integrations')
    await openAnthropicConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Claude', { exact: true }).fill(displayName)
    await dialog.getByPlaceholder('sk-ant-admin01-...').fill(`sk-ant-api03-${'A'.repeat(60)}`)
    await dialog.getByRole('button', { name: '作成する' }).click()

    // ダイアログ内に原因別のエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('通常の API キー', { exact: false })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    ).toHaveCount(0)
  })

  test('1Password インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E')

    await page.goto('/integrations')
    await connectOnePasswordIntegration(page, displayName)

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card).toBeVisible()
    // 同期タグ（未入力なら既定値 seiton）が表示情報としてカードに出る
    await expect(card.getByText('同期タグ:')).toBeVisible()
    await expect(card.getByText('seiton', { exact: true })).toBeVisible()

    // 1Password はボタンが最も多く、ボタン群を横並びに固定すると名前が押し潰されて
    // 1 文字ずつ改行されるレイアウト崩れがあった。名前が 1 行（text-sm の行高 20px）に
    // 収まり、ボタン群が名前の下に折り返されて全て操作できる状態であることを確認する
    const nameBox = await card.getByText(displayName, { exact: true }).boundingBox()
    expect(nameBox?.height).toBeLessThan(30)
    await expect(card.getByRole('button', { name: '同期対象を管理' })).toBeVisible()
    await expect(card.getByRole('button', { name: '切断' })).toBeVisible()

    await disconnectIntegration(page, card)
  })

  test('形式が不正な 1Password Service Account トークンはエラーになり作成されない', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E-Invalid')

    await page.goto('/integrations')
    await openOnePasswordConnectDialog(page)

    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('1Password', { exact: true }).fill(displayName)
    // ops_ プレフィックスのない値は形式エラー
    await dialog.getByPlaceholder('ops_...').fill('not-a-service-account-token')
    await dialog.getByRole('button', { name: '作成する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(
      dialog.getByText('Service Account トークンの形式が正しくありません', { exact: false }),
    ).toBeVisible()

    // 壊れたトークンで作成されていないことをサーバーから取得し直した一覧で確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    ).toHaveCount(0)
  })

  test('1Password の同期対象管理ダイアログで接続設定を変更できる', async ({ page }) => {
    const displayName = uniqueName('1Password-E2E-Config')

    await page.goto('/integrations')
    await connectOnePasswordIntegration(page, displayName)

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await card.getByRole('button', { name: '同期対象を管理' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('同期対象を管理')).toBeVisible()
    // まだスキャンしていないため、候補なしの案内が表示される
    await expect(dialog.getByText('同期候補はありません', { exact: false })).toBeVisible()
    await expect(dialog.getByText('同期中のアイテムはありません', { exact: false })).toBeVisible()

    // 同期タグを変更して保存する
    await dialog.getByLabel('同期タグ').fill('nhi-audit')
    await dialog.getByRole('button', { name: '接続設定を保存' }).click()
    await expect(dialog.getByText('接続設定を保存しました')).toBeVisible()
    await dialog.getByRole('button', { name: '閉じる' }).click()

    // カードの表示情報が新しいタグに追随する
    await expect(card.getByText('nhi-audit', { exact: true })).toBeVisible()

    await disconnectIntegration(page, card)
  })

  test('接続済みインテグレーションの名称を変更できる', async ({ page }) => {
    const otherDisplayName = uniqueName('GitHub-Other')
    const displayName = uniqueName('GitHub-Rename')
    const renamedDisplayName = uniqueName('GitHub-Renamed')

    await page.goto('/integrations')
    // カードごとに名称変更ダイアログが存在するため、複数枚ある状態で操作する。
    // 一覧は作成日時の降順なので、後から作った otherDisplayName が 1 枚目に来る。
    // ダイアログ内の input の id が固有でないと、2 枚目以降の label は 1 枚目の
    // input に結び付いてしまうため、あえて 2 枚目を操作対象にする
    await connectGitHubIntegration(page, displayName)
    await connectGitHubIntegration(page, otherDisplayName)

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await card.getByRole('button', { name: '名称を変更' }).click()

    const renameDialog = page.getByRole('dialog')
    await expect(renameDialog.getByText('インテグレーションの名称変更')).toBeVisible()
    // 現在の名前が初期値として入っている
    await expect(renameDialog.getByLabel('表示名')).toHaveValue(displayName)

    await renameDialog.getByLabel('表示名').fill(renamedDisplayName)
    await renameDialog.getByRole('button', { name: '保存する' }).click()

    // 新しい名前のカードに置き換わり、認証情報はそのまま残る
    const renamedCard = page.getByTestId('integration-card').filter({ hasText: renamedDisplayName })
    await expect(renamedCard).toBeVisible()
    await expect(renamedCard.getByText('認証情報設定済み')).toBeVisible()
    await expect(page.getByTestId('integration-card').filter({ hasText: displayName })).toBeHidden()
    // 他のカードは変更されない
    await expect(
      page.getByTestId('integration-card').filter({ hasText: otherDisplayName }),
    ).toBeVisible()

    await disconnectIntegration(page, renamedCard)
    await disconnectIntegration(
      page,
      page.getByTestId('integration-card').filter({ hasText: otherDisplayName }),
    )
  })

  test('接続すると預けた認証情報がインベントリに自動登録され、接続中はロックされる', async ({ page }) => {
    const displayName = uniqueName('GitHub-SelfInv')

    await page.goto('/integrations')
    await connectGitHubIntegration(page, displayName)

    // 管理 Credential が自動生成され、カードから辿れる
    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    const inventoryLink = card.getByRole('link', { name: 'インベントリで見る' })
    await expect(inventoryLink).toBeVisible()
    await inventoryLink.click()

    // Credential 詳細: seiton 管理バッジが付き、接続中は削除できない
    await expect(page).toHaveURL(/\/inventory\/credentials\/[\w-]+$/)
    // 詳細ページは dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
    await expect(page.getByText('seiton 管理').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'アーカイブ', exact: true })).toBeDisabled()

    // seiton への格納事実を表す Location（サービス名 seiton）が紐付いている。
    // アプリ名も "seiton" のため、セクション内に絞って探す
    const linkedLocations = page.getByTestId('linked-locations-section')
    await expect(linkedLocations.getByText('seiton', { exact: true })).toBeVisible()
    const credentialUrl = page.url()

    // システムノートが自動生成され、管理メンバーがいる間はアーカイブ・削除できない
    await page.goto('/notes')
    await page.getByRole('link', { name: /seiton インテグレーション認証情報/ }).first().click()
    await expect(page).toHaveURL(/\/notes\/[\w-]+$/)
    // ノート詳細は dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
    await expect(page.getByRole('heading', { name: /seiton インテグレーション認証情報/ })).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByRole('button', { name: 'アーカイブ', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: '削除', exact: true })).toBeDisabled()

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
    await page.goto('/integrations')
    await disconnectIntegration(
      page,
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    )
    await page.goto(credentialUrl)
    await expect(page.getByRole('button', { name: 'アーカイブ', exact: true })).toBeEnabled({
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
    await dialog.getByPlaceholder('ap-northeast-1', { exact: true }).fill('ap-northeast-1')
    await dialog.getByRole('button', { name: '作成する' }).click()

    // キーを預からないため、認証情報の状態ではなくロール連携である旨と接続設定が表示される
    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('IAM ロール連携（認証キーの預かりなし）')).toBeVisible()
    await expect(card.getByText('Role ARN:')).toContainText(
      'arn:aws:iam::123456789012:role/seiton-e2e-scanner',
    )
    await expect(card.getByText('Region:')).toContainText('ap-northeast-1')
    // 認証情報の設定ボタンは表示されない
    await expect(card.getByRole('button', { name: '認証情報を設定' })).toBeHidden()

    await disconnectIntegration(page, card)
  })

  test('AWS の接続設定を後から編集できる', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-Edit')

    await page.goto('/integrations')
    await connectAWSIntegration(page, displayName, {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-before',
      region: 'ap-northeast-1',
    })

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await card.getByRole('button', { name: '接続設定を編集' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('接続設定を編集')).toBeVisible()
    // 非秘密の値なので現在の設定が初期表示される
    await expect(dialog.getByLabel('IAM ロール ARN')).toHaveValue('arn:aws:iam::123456789012:role/seiton-before')
    await expect(dialog.getByLabel('リージョン')).toHaveValue('ap-northeast-1')

    await dialog.getByLabel('IAM ロール ARN').fill('arn:aws:iam::123456789012:role/seiton-after')
    await dialog.getByLabel('リージョン').fill('us-east-1')
    await dialog.getByRole('button', { name: '保存する' }).click()

    await expect(card.getByText('Role ARN:')).toContainText('arn:aws:iam::123456789012:role/seiton-after')
    await expect(card.getByText('Region:')).toContainText('us-east-1')

    await disconnectIntegration(page, card)
  })

  test('接続設定の編集で不正なロール ARN は保存できない', async ({ page }) => {
    const displayName = uniqueName('AWS-E2E-EditInvalid')

    await page.goto('/integrations')
    await connectAWSIntegration(page, displayName, {
      roleArn: 'arn:aws:iam::123456789012:role/seiton-keep',
      region: 'ap-northeast-1',
    })

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await card.getByRole('button', { name: '接続設定を編集' }).click()

    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('IAM ロール ARN').fill('not-an-arn')
    await dialog.getByRole('button', { name: '保存する' }).click()

    await expect(dialog.getByText('AWS の接続設定が不正です', { exact: false })).toBeVisible()

    // 元の値が保持されている
    await page.reload()
    await expect(card.getByText('Role ARN:')).toContainText('arn:aws:iam::123456789012:role/seiton-keep')

    await disconnectIntegration(page, card)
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
    await dialog.getByPlaceholder('ap-northeast-1', { exact: true }).fill('ap-northeast-1')
    await dialog.getByRole('button', { name: '作成する' }).click()

    // ダイアログ内にエラーが表示される（= API が 400 を返した）
    await expect(dialog.getByText('AWS の接続設定が不正です', { exact: false })).toBeVisible()

    // 再読み込みしてもインテグレーションが作られていないことを確認する
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(
      page.getByTestId('integration-card').filter({ hasText: displayName }),
    ).toHaveCount(0)
  })

  test('設定済みの認証情報を上書きできる（既存の値は表示されない）', async ({ page }) => {
    const displayName = uniqueName('GitHub-CredUpdate')

    await page.goto('/integrations')
    await connectGitHubIntegration(page, displayName, { appId: '11111', installationId: '222' })

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('App ID:')).toContainText('11111')

    await card.getByRole('button', { name: '認証情報を更新' }).click()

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
    await expect(card.getByText('App ID:')).toContainText('99999')
    await expect(card.getByText('Installation ID:')).toContainText('888')
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    await disconnectIntegration(page, card)
  })
})

async function connectAWSIntegration(
  page: Page,
  displayName: string,
  config: { roleArn: string; region: string },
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
  await dialog.getByPlaceholder('ap-northeast-1', { exact: true }).fill(config.region)
  await dialog.getByRole('button', { name: '作成する' }).click()

  await expect(
    page.getByTestId('integration-card').filter({ hasText: displayName }).getByText('Role ARN:'),
  ).toBeVisible()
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
  await dialog.getByRole('button', { name: '作成する' }).click()

  const card = page.getByTestId('integration-card').filter({ hasText: displayName })
  await expect(card.getByText('認証情報設定済み')).toBeVisible()
}

async function disconnectIntegration(page: Page, card: Locator) {
  await card.getByRole('button', { name: '切断', exact: true }).click()
  const deleteDialog = page.getByRole('dialog')
  await expect(deleteDialog.getByText('インテグレーションの切断')).toBeVisible()
  await deleteDialog.getByRole('button', { name: '切断する' }).click()
  await expect(card).toBeHidden()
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
  await dialog.getByRole('button', { name: '作成する' }).click()

  const card = page.getByTestId('integration-card').filter({ hasText: displayName })
  await expect(card.getByText('認証情報設定済み')).toBeVisible()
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
  // Admin API Key の最高権限であることの警告が出る
  await expect(dialog.getByText('最高権限級のキー', { exact: false })).toBeVisible()
  // インテグレーション作成時は外部 API を呼ばないため、形式が正しいキーであればよい
  await dialog.getByPlaceholder('sk-ant-admin01-...').fill(`sk-ant-admin01-${'A'.repeat(60)}`)
  await dialog.getByRole('button', { name: '作成する' }).click()

  const card = page.getByTestId('integration-card').filter({ hasText: displayName })
  await expect(card.getByText('認証情報設定済み')).toBeVisible()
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

async function connectOnePasswordIntegration(page: Page, displayName: string) {
  await openOnePasswordConnectDialog(page)

  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('1Password', { exact: true }).fill(displayName)
  // インテグレーション作成時は外部 API を呼ばないため、形式が正しいトークンであればよい
  await dialog.getByPlaceholder('ops_...').fill(`ops_${'A'.repeat(40)}`)
  await dialog.getByRole('button', { name: '作成する' }).click()

  const card = page.getByTestId('integration-card').filter({ hasText: displayName })
  await expect(card.getByText('認証情報設定済み')).toBeVisible()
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
