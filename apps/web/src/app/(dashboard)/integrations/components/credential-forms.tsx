'use client'

import { useState } from 'react'
import { DocsLink } from '@/components/docs-link'
import { apiErrorMessage } from '@/lib/api-error'

type CredentialFormProps = {
  /**
   * 作成・保存を実行する。成否を返す実装（作成ダイアログ）では、フォーム側が
   * 成功時の画面遷移（完了画面の表示・ダイアログを閉じる）を制御できる
   */
  onSubmit: (data: Record<string, unknown>) => void | boolean | Promise<void | boolean>
  isSaving: boolean
  error: string | null
  submitLabel?: string
}

/** キーレス方式でユーザーがテナント SA に付与するロール（ユーザードキュメントと揃える） */
const GCP_REQUIRED_ROLES = [
  { role: 'roles/iam.serviceAccountViewer', purpose: 'サービスアカウントとキーの一覧' },
  { role: 'roles/secretmanager.viewer', purpose: 'Secret Manager のシークレット一覧' },
  { role: 'roles/serviceusage.apiKeysViewer', purpose: 'API キーの一覧' },
] as const

/** 組織全体をスキャンする場合に追加で必要なロール */
const GCP_ORGANIZATION_SCOPE_ROLE = {
  role: 'roles/browser',
  purpose: '配下プロジェクトの列挙',
} as const

type GCPAuthMethod = 'impersonation' | 'service_account_key'
type GCPScanScope = 'project' | 'organization'

/** スキャン範囲に応じてテナント SA へ付与するロール一覧を返す */
function rolesForGCPScope(scope: GCPScanScope) {
  return [...GCP_REQUIRED_ROLES, ...(scope === 'organization' ? [GCP_ORGANIZATION_SCOPE_ROLE] : [])]
}

/** 連携先の設定に貼り付けてもらう値の表示＋コピー */
export function CopyableValue({ value, testId }: { value: string; testId: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // クリップボードが使えない環境では、表示されている値を手で選択してもらう
    }
  }

  return (
    <div className="flex items-center gap-2">
      <code
        data-testid={testId}
        className="flex-1 text-xs font-mono bg-white border rounded px-2 py-1.5 text-gray-700 break-all"
      >
        {value}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        className="px-2.5 py-1.5 text-xs rounded-md border text-gray-600 hover:bg-white transition-colors shrink-0"
      >
        {copied ? 'コピーしました' : 'コピー'}
      </button>
    </div>
  )
}

/**
 * テナント SA のメールアドレス表示＋コピー。
 * フォームの方式選択パネルと作成後のセットアップ手順の両方で使い、表示・testid・
 * コピー動作が 2 画面でずれないようにする
 */
function TenantServiceAccountEmail({ email }: { email: string }) {
  return <CopyableValue value={email} testId="gcp-tenant-service-account" />
}

/** AWS のロールの信頼ポリシーに設定してもらう ExternalId（接続フォームと編集ダイアログで共用） */
export function AWSExternalIdField({ externalId }: { externalId: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-600 mb-1">ExternalId</p>
      <CopyableValue value={externalId} testId="aws-external-id" />
      <p className="text-xs text-gray-400 mt-0.5">
        IAM ロールの信頼ポリシーに、この値を sts:ExternalId の条件として設定してください
      </p>
    </div>
  )
}

/** キーレス方式で付与するロール一覧（フォームとセットアップ手順で共用） */
function GCPRolesList({ scope }: { scope: GCPScanScope }) {
  return (
    <ul className="space-y-0.5">
      {rolesForGCPScope(scope).map((r) => (
        <li key={r.role} className="text-xs text-gray-500">
          <code className="font-mono text-gray-700">{r.role}</code> — {r.purpose}
        </li>
      ))}
    </ul>
  )
}

/**
 * Google Cloud 接続フォーム。
 *
 * 認証方式は 2 つある（docs/specs/spec-gcp-keyless.md）。
 * - キーレス（推奨）: seiton が払い出すテナント SA に閲覧ロールを付与してもらう。
 *   キーはどこにも作られない。方式を選んだ時点で SA を発行し、メールアドレスを表示する
 * - サービスアカウントキー: 従来方式。キー作成が組織ポリシーで禁止されている場合や
 *   ドメイン制限共有で外部プリンシパルへの付与ができない場合のフォールバック
 */
export function GCPCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  onFinished,
}: CredentialFormProps & {
  /**
   * 保存が完了してフォームを閉じてよくなったときに呼ぶ（作成ダイアログでは onClose）。
   * キーレス方式では閉じる前にセットアップ手順（ロール付与 → スキャン）を表示する
   */
  onFinished?: () => void
}) {
  const [authMethod, setAuthMethod] = useState<GCPAuthMethod | null>(null)
  const [tenantEmail, setTenantEmail] = useState<string | null>(null)
  const [isProvisioning, setIsProvisioning] = useState(false)
  const [provisioningError, setProvisioningError] = useState<string | null>(null)
  const [saKeyJson, setSaKeyJson] = useState('')
  const [scope, setScope] = useState<GCPScanScope>('project')
  const [gcpOrgId, setGcpOrgId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [showSetupGuide, setShowSetupGuide] = useState(false)

  // キーレスを選んだ時点でテナント SA を発行する（発行 API は組織ごとに冪等）
  async function selectKeyless() {
    setAuthMethod('impersonation')
    if (tenantEmail || isProvisioning) return

    setIsProvisioning(true)
    setProvisioningError(null)
    try {
      const res = await fetch('/api/integrations/gcp/tenant-service-account', { method: 'POST' })
      if (!res.ok) {
        setProvisioningError(await apiErrorMessage(res, 'サービスアカウントの発行に失敗しました'))
        return
      }
      const data = (await res.json()) as { email?: string }
      if (typeof data.email !== 'string') {
        setProvisioningError('サービスアカウントの発行に失敗しました')
        return
      }
      setTenantEmail(data.email)
    } catch {
      setProvisioningError('サービスアカウントの発行に失敗しました')
    } finally {
      setIsProvisioning(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!authMethod) return

    const scanScope =
      scope === 'project'
        ? { scope: 'project' as const, projectId: projectId.trim() }
        : { scope: 'organization' as const, organizationId: gcpOrgId.trim() }

    // キーレス方式ではテナント SA のメールアドレスを送らない。
    // サーバがセッションの組織から解決する（confused deputy 対策）
    const result = await onSubmit(
      authMethod === 'impersonation'
        ? { type: 'gcp', authMethod, ...scanScope }
        : { type: 'gcp', authMethod, serviceAccountKeyJson: saKeyJson, ...scanScope },
    )

    // 成否を返さない実装（認証情報の上書きダイアログ）では従来どおり呼び出し元に任せる
    if (result !== true) return

    // キーレス方式は保存しただけでは動かない（ロール付与が残っている）ため、
    // 閉じずにセットアップ手順を表示する。キー方式はここで完了なので閉じる
    if (authMethod === 'impersonation') {
      setShowSetupGuide(true)
    } else {
      onFinished?.()
    }
  }

  const canSubmit =
    authMethod !== null &&
    (authMethod === 'service_account_key' || tenantEmail !== null) &&
    (scope === 'project' ? projectId.trim() !== '' : gcpOrgId.trim() !== '')

  if (showSetupGuide && tenantEmail) {
    return (
      <GCPKeylessSetupGuide
        tenantEmail={tenantEmail}
        scope={scope}
        scopeId={scope === 'project' ? projectId.trim() : gcpOrgId.trim()}
        onClose={() => onFinished?.()}
      />
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink slug="integrations/google-cloud" label="Google Cloud のセットアップ手順を見る" />

      <fieldset>
        <legend className="block text-xs font-medium text-gray-600 mb-1.5">
          認証方式 <span className="text-red-500">*</span>
        </legend>
        <div className="space-y-2">
          <label className="flex gap-2.5 items-start p-3 border rounded-md cursor-pointer bg-white hover:bg-gray-50">
            <input
              type="radio"
              name="gcp-auth-method"
              className="mt-0.5"
              checked={authMethod === 'impersonation'}
              onChange={() => void selectKeyless()}
            />
            <span className="text-sm">
              <span className="font-medium">キーレス（推奨）</span>
              <span className="block text-xs text-gray-500 mt-0.5">
                seiton が発行するサービスアカウントに、閲覧ロールを付与して接続します。
                キーを作成・保管する必要がありません
              </span>
            </span>
          </label>
          <label className="flex gap-2.5 items-start p-3 border rounded-md cursor-pointer bg-white hover:bg-gray-50">
            <input
              type="radio"
              name="gcp-auth-method"
              className="mt-0.5"
              checked={authMethod === 'service_account_key'}
              onChange={() => setAuthMethod('service_account_key')}
            />
            <span className="text-sm">
              <span className="font-medium">サービスアカウントキー</span>
              <span className="block text-xs text-gray-500 mt-0.5">
                自分で作成したサービスアカウントのキー JSON を預けます
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      {authMethod === 'impersonation' && (
        <div className="p-3 border rounded-md bg-gray-50 space-y-2.5">
          {isProvisioning && (
            <p className="text-xs text-gray-500">サービスアカウントを発行しています...</p>
          )}
          {provisioningError && (
            <div className="flex items-start gap-2">
              <p className="text-xs text-red-600 flex-1">{provisioningError}</p>
              {/* checked 済みラジオの再クリックでは change が発火しないため、明示的な再試行導線を置く */}
              <button
                type="button"
                onClick={() => void selectKeyless()}
                className="px-2.5 py-1 text-xs rounded-md border text-gray-600 hover:bg-white transition-colors shrink-0"
              >
                再試行
              </button>
            </div>
          )}
          {tenantEmail && (
            <>
              <div>
                <p className="text-xs font-medium text-gray-600 mb-1">
                  このサービスアカウントにロールを付与してください
                </p>
                <TenantServiceAccountEmail email={tenantEmail} />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-600 mb-1">付与するロール</p>
                <GCPRolesList scope={scope} />
              </div>
            </>
          )}
        </div>
      )}

      {authMethod === 'service_account_key' && (
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            サービスアカウントキー JSON <span className="text-red-500">*</span>
          </label>
          <textarea
            required
            value={saKeyJson}
            onChange={(e) => setSaKeyJson(e.target.value)}
            placeholder='{"type":"service_account","project_id":"...","private_key":"...",...}'
            rows={6}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
          />
        </div>
      )}

      {authMethod && (
        <fieldset>
          <legend className="block text-xs font-medium text-gray-600 mb-1.5">
            スキャン範囲 <span className="text-red-500">*</span>
          </legend>
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="gcp-scan-scope"
                checked={scope === 'project'}
                onChange={() => setScope('project')}
              />
              プロジェクト
            </label>
            {scope === 'project' && (
              <input
                type="text"
                required
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="my-project-id"
                aria-label="Project ID"
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
              />
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="gcp-scan-scope"
                checked={scope === 'organization'}
                onChange={() => setScope('organization')}
              />
              組織全体
            </label>
            {scope === 'organization' && (
              <input
                type="text"
                required
                // サーバ側スキーマ（GCP_ORGANIZATION_ID_REGEX）と揃えた数値チェック。
                // API の 400 は汎用メッセージに潰れるため、原因はここで入力時に伝える
                pattern="\d{1,25}"
                title="組織 ID は数値で入力します（例: 123456789012）"
                inputMode="numeric"
                maxLength={25}
                value={gcpOrgId}
                onChange={(e) => setGcpOrgId(e.target.value)}
                placeholder="123456789012"
                aria-label="Organization ID"
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
              />
            )}
          </div>
        </fieldset>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving || !canSubmit}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export type GCPKeylessSetupGuideProps = {
  tenantEmail: string
  scope: GCPScanScope
  /** スキャン範囲に入力した Project ID または Organization ID（付与先の案内に使う） */
  scopeId: string
  onClose: () => void
}

/**
 * キーレス接続の作成直後に表示するセットアップ手順。
 *
 * 接続を作成しただけではスキャンできない（テナント SA へのロール付与が残っている）ため、
 * ダイアログを閉じる前に残りの手順を明示する。フォームで表示していたロール一覧と同じ
 * 内容をここでも示し、ユーザーが IAM 画面へ移動した後に迷わないようにする
 */
export function GCPKeylessSetupGuide({ tenantEmail, scope, scopeId, onClose }: GCPKeylessSetupGuideProps) {
  const grantTarget =
    scope === 'project'
      ? `プロジェクト「${scopeId}」の IAM`
      : `組織（${scopeId}）レベルの IAM`

  return (
    <div className="space-y-4" data-testid="gcp-keyless-setup-guide">
      <div className="flex items-center gap-2 text-sm text-green-700">
        <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
        </svg>
        接続を作成しました。スキャンを実行する前に、残りのセットアップを完了してください
      </div>

      <div className="p-3 border rounded-md bg-gray-50 space-y-3">
        <div>
          <p className="text-xs font-medium text-gray-600 mb-1">
            1. {grantTarget} で、このサービスアカウントにロールを付与する
          </p>
          <TenantServiceAccountEmail email={tenantEmail} />
          <div className="mt-2">
            <GCPRolesList scope={scope} />
          </div>
        </div>
        <div>
          <p className="text-xs font-medium text-gray-600">
            2. インテグレーションの詳細ページで「スキャン実行」をクリックする
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            IAM の変更は反映に数十秒かかることがあります。権限エラーになった場合は少し待ってから再実行してください
          </p>
        </div>
      </div>

      <DocsLink slug="integrations/google-cloud" label="詳しい手順をドキュメントで見る" />

      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 transition-colors"
        >
          閉じる
        </button>
      </div>
    </div>
  )
}

/**
 * AWS 接続設定フォーム。
 * AWS はキーを預からず AssumeRole で連携するため、ここで入力するのは
 * 非秘密の接続設定（ロール ARN / リージョン）であり credential ではない
 */
export function AWSConfigForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  externalId,
}: CredentialFormProps & { externalId: string }) {
  const [roleArn, setRoleArn] = useState('')
  const [region, setRegion] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      roleArn: roleArn.trim(),
      region: region.trim(),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/aws"
        label="IAM ロールの作成とセットアップ手順を見る"
      />
      <AWSExternalIdField externalId={externalId} />
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          IAM ロール ARN <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="text"
          value={roleArn}
          onChange={(e) => setRoleArn(e.target.value)}
          placeholder="arn:aws:iam::123456789012:role/seiton-scanner"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          seiton が AssumeRole する読み取り専用ロールの ARN。アクセスキーは預かりません
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          リージョン <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="text"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          placeholder="ap-northeast-1"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">Secrets Manager をスキャンするリージョン</p>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export function AnthropicCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: CredentialFormProps) {
  const [adminApiKey, setAdminApiKey] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'anthropic',
      adminApiKey,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/anthropic"
        label="Admin API Key の発行とセットアップ手順を見る"
      />
      <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 space-y-1">
        <p>
          Admin API Key は組織全体を操作できる最高権限級のキーです。seiton はキーの一覧取得にしか使いませんが、
          預ける前に組織の管理者と共有の可否を確認してください。
        </p>
        <p>
          Admin API は個人アカウント・Claude for Enterprise・Claude Platform on AWS では利用できません。
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Admin API Key <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="password"
          value={adminApiKey}
          onChange={(e) => setAdminApiKey(e.target.value)}
          placeholder="sk-ant-admin01-..."
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          通常の API キー（sk-ant-api…）ではなく、Claude Console の Settings → Admin keys で発行したキーを貼り付けてください
        </p>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export function CloudflareCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: CredentialFormProps) {
  const [apiToken, setApiToken] = useState('')
  const [accountId, setAccountId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'cloudflare',
      apiToken,
      accountId,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/cloudflare"
        label="API トークンの作成とセットアップ手順を見る"
      />
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          API トークン <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="password"
          value={apiToken}
          onChange={(e) => setApiToken(e.target.value)}
          placeholder="Cloudflare ダッシュボードで発行した API トークン"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          Global API Key ではなく、スキャン用に発行した API トークンを貼り付けてください
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Account ID <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="text"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          placeholder="0123456789abcdef0123456789abcdef"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">スキャン対象のアカウント</p>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

/**
 * 1Password の接続フォームが onSubmit へ渡す payload。
 * credential と非秘密の config を同時に受け取る初のプロバイダのため、
 * 汎用の CredentialFormProps（Record<string, unknown>）ではなく型で判別できる形にする
 * （誤って認証情報更新ダイアログへ配線して不正な形が PUT されるのを型で防ぐ）
 */
export type OnePasswordConnectPayload = {
  credential: { type: 'onepassword'; serviceAccountToken: string }
  config: { onepasswordSyncTag?: string; onepasswordAccountUrl?: string }
}

type OnePasswordConnectFormProps = Omit<CredentialFormProps, 'onSubmit'> & {
  onSubmit: (data: OnePasswordConnectPayload) => void
}

/**
 * 1Password の接続フォーム（新規接続用）。
 * Service Account トークン（credential）に加えて、同期タグ・アカウント URL
 * （非秘密の config）を受け取るため、onSubmit には { credential, config } を渡す
 */
export function OnePasswordConnectForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: OnePasswordConnectFormProps) {
  const [serviceAccountToken, setServiceAccountToken] = useState('')
  const [syncTag, setSyncTag] = useState('')
  const [accountUrl, setAccountUrl] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      credential: {
        type: 'onepassword',
        serviceAccountToken,
      },
      config: {
        onepasswordSyncTag: syncTag.trim() || undefined,
        onepasswordAccountUrl: accountUrl.trim() || undefined,
      },
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/1password"
        label="Service Account の作成とセットアップ手順を見る"
      />
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Service Account トークン <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="password"
          value={serviceAccountToken}
          onChange={(e) => setServiceAccountToken(e.target.value)}
          placeholder="ops_..."
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          スキャン対象の Vault のみに読み取り権限を付与した Service Account のトークンを貼り付けてください
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          同期タグ
        </label>
        <input
          type="text"
          value={syncTag}
          onChange={(e) => setSyncTag(e.target.value)}
          placeholder="seiton"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          このタグを付けたアイテムが同期候補として検出されます（未入力の場合は「seiton」）
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          アカウント URL
        </label>
        <input
          type="text"
          value={accountUrl}
          onChange={(e) => setAccountUrl(e.target.value)}
          placeholder="https://my.1password.com"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          検出したアイテムへのリンク生成に使用します（任意）
        </p>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

/**
 * 1Password の認証情報フォーム（上書き用）。
 * トークンのローテーション（Vault アクセス範囲の変更もトークン再発行で行う）に使う。
 * 同期タグ・アカウント URL の変更は同期対象管理ダイアログ側で行う
 */
export function OnePasswordCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: CredentialFormProps) {
  const [serviceAccountToken, setServiceAccountToken] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'onepassword',
      serviceAccountToken,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/1password"
        label="Service Account の作成とセットアップ手順を見る"
      />
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Service Account トークン <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="password"
          value={serviceAccountToken}
          onChange={(e) => setServiceAccountToken(e.target.value)}
          placeholder="ops_..."
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          アクセスできる Vault を変更する場合も、新しく発行したトークンをここで上書きします
        </p>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export function GitHubCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: CredentialFormProps) {
  const [appId, setAppId] = useState('')
  const [privateKey, setPrivateKey] = useState('')
  const [installationId, setInstallationId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'github',
      appId,
      privateKey,
      installationId: Number(installationId),
      method: 'private_key',
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/github"
        label="GitHub App の作成とセットアップ手順を見る"
      />
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          App ID <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="text"
          value={appId}
          onChange={(e) => setAppId(e.target.value)}
          placeholder="123456"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Private Key <span className="text-red-500">*</span>
        </label>
        <textarea
          required
          value={privateKey}
          onChange={(e) => setPrivateKey(e.target.value)}
          placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
          rows={4}
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
        />
        <p className="text-xs text-gray-400 mt-0.5">
          GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Installation ID <span className="text-red-500">*</span>
        </label>
        <input
          required
          type="number"
          value={installationId}
          onChange={(e) => setInstallationId(e.target.value)}
          placeholder="12345678"
          className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {isSaving ? '保存中...' : submitLabel}
        </button>
      </div>
    </form>
  )
}
