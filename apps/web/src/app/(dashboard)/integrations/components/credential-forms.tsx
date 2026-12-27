'use client'

import { useId, useState } from 'react'
import {
  ANTHROPIC_IDENTITY_TOKEN_AUDIENCE,
  AWS_ALL_REGIONS,
  GOOGLE_IDENTITY_TOKEN_ISSUER,
  splitAWSRegions,
  type AWSRegionSetting,
} from '@seiton/shared'
import { CircleCheck } from 'lucide-react'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { Button } from '@/components/ui/button'
import { Field, Input, Textarea, TextField } from '@/components/ui/field'
import { AuthMethodField, TenantServiceAccountPanel, useTenantServiceAccount } from './tenant-service-account'

type CredentialFormProps = {
  /**
   * 作成・保存を実行する。成否を返す実装（作成ダイアログ）では、フォーム側が
   * 成功時の画面遷移（完了画面の表示・ダイアログを閉じる）を制御できる
   */
  onSubmit: (data: Record<string, unknown>) => void | boolean | Promise<void | boolean>
  isSaving: boolean
  error: string | null
  submitLabel?: string
  busyLabel?: string
}

/** 失敗の理由と送信ボタン */
function FormSubmit({
  error,
  isSaving,
  label,
  busyLabel,
  disabled,
}: {
  error: string | null
  isSaving: boolean
  label: string
  busyLabel: string
  disabled?: boolean
}) {
  return (
    <>
      {error && <ErrorBanner message={error} />}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={disabled} busy={isSaving} busyLabel={busyLabel}>
          {label}
        </Button>
      </div>
    </>
  )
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
        className="flex-1 break-all rounded-md border bg-background px-2 py-1.5 font-mono text-xs"
      >
        {value}
      </code>
      <Button size="sm" onClick={() => void copy()}>
        {copied ? 'コピーしました' : 'コピー'}
      </Button>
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
      <p className="mb-1.5 text-sm font-medium">ExternalId</p>
      <CopyableValue value={externalId} testId="aws-external-id" />
      <p className="mt-1.5 text-xs text-muted-foreground">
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
        <li key={r.role} className="text-xs text-muted-foreground">
          <code className="font-mono text-foreground">{r.role}</code> — {r.purpose}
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
  busyLabel = '保存中...',
  onFinished,
}: CredentialFormProps & {
  /**
   * 保存が完了してフォームを閉じてよくなったときに呼ぶ（作成ダイアログでは onClose）。
   * キーレス方式では閉じる前にセットアップ手順（ロール付与 → スキャン）を表示する
   */
  onFinished?: () => void
}) {
  const saKeyId = useId()
  const [authMethod, setAuthMethod] = useState<GCPAuthMethod | null>(null)
  const tenant = useTenantServiceAccount()
  const tenantEmail = tenant.serviceAccount?.email ?? null
  const [saKeyJson, setSaKeyJson] = useState('')
  const [scope, setScope] = useState<GCPScanScope>('project')
  const [gcpOrgId, setGcpOrgId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [showSetupGuide, setShowSetupGuide] = useState(false)

  function selectAuthMethod(method: GCPAuthMethod) {
    setAuthMethod(method)
    if (method === 'impersonation') void tenant.provision()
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

      <AuthMethodField
        name="gcp-auth-method"
        value={authMethod}
        onChange={selectAuthMethod}
        options={[
          {
            value: 'impersonation',
            label: 'キーレス（推奨）',
            description:
              'seiton が発行するサービスアカウントに、閲覧ロールを付与して接続します。キーを作成・保管する必要がありません',
          },
          {
            value: 'service_account_key',
            label: 'サービスアカウントキー',
            description: '自分で作成したサービスアカウントのキー JSON を預けます',
          },
        ]}
      />

      {authMethod === 'impersonation' && (
        <TenantServiceAccountPanel tenant={tenant}>
          <div>
            <p className="mb-1.5 text-sm font-medium">
              このサービスアカウントにロールを付与してください
            </p>
            {tenantEmail && <TenantServiceAccountEmail email={tenantEmail} />}
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium">付与するロール</p>
            <GCPRolesList scope={scope} />
          </div>
        </TenantServiceAccountPanel>
      )}

      {authMethod === 'service_account_key' && (
        <Field htmlFor={saKeyId} label="サービスアカウントキー JSON" required>
          <Textarea
            id={saKeyId}
            required
            value={saKeyJson}
            onChange={(e) => setSaKeyJson(e.target.value)}
            placeholder='{"type":"service_account","project_id":"...","private_key":"...",...}'
            rows={6}
            className="font-mono"
          />
        </Field>
      )}

      {authMethod && (
        <fieldset>
          <legend className="mb-1.5 block text-sm font-medium">
            スキャン範囲 <span className="text-danger">*</span>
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
              <Input
                type="text"
                required
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="my-project-id"
                aria-label="Project ID"
                className="font-mono"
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
              <Input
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
                className="font-mono"
              />
            )}
          </div>
        </fieldset>
      )}

      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} disabled={!canSubmit} />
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
      <div className="flex items-center gap-2 text-sm text-success">
        <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        接続を作成しました。スキャンを実行する前に、残りのセットアップを完了してください
      </div>

      <div className="space-y-3 rounded-md bg-muted p-3">
        <div>
          <p className="mb-1.5 text-sm font-medium">
            1. {grantTarget} で、このサービスアカウントにロールを付与する
          </p>
          <TenantServiceAccountEmail email={tenantEmail} />
          <div className="mt-2">
            <GCPRolesList scope={scope} />
          </div>
        </div>
        <div>
          <p className="text-sm font-medium">
            2. インテグレーションの詳細ページで「スキャン実行」をクリックする
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            IAM の変更は反映に数十秒かかることがあります。権限エラーになった場合は少し待ってから再実行してください
          </p>
        </div>
      </div>

      <DocsLink slug="integrations/google-cloud" label="詳しい手順をドキュメントで見る" />

      <div className="flex items-center gap-2 justify-end pt-2">
        <Button variant="primary" onClick={onClose}>
          閉じる
        </Button>
      </div>
    </div>
  )
}

/** リージョンの入力の状態。選び直しても入力した内容を失わないよう、選択と文字を分けて持つ */
export type AWSRegionsInput = { all: boolean; text: string }

export function awsRegionsInput(regions: AWSRegionSetting): AWSRegionsInput {
  return regions === AWS_ALL_REGIONS ? { all: true, text: '' } : { all: false, text: regions.join('\n') }
}

export function awsRegionsValue({ all, text }: AWSRegionsInput): AWSRegionSetting {
  return all ? AWS_ALL_REGIONS : splitAWSRegions(text)
}

/** AWS のリージョンの入力。接続時と、接続設定の編集で共用する */
export function AWSRegionsField({
  value,
  onChange,
  hint,
}: {
  value: AWSRegionsInput
  onChange: (value: AWSRegionsInput) => void
  hint: string
}) {
  const id = useId()
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium">
        リージョン <span className="text-danger">*</span>
      </legend>
      <div className="space-y-2">
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input
            type="radio"
            name={`${id}-mode`}
            className="mt-1"
            checked={value.all}
            onChange={() => onChange({ ...value, all: true })}
            aria-describedby={`${id}-all`}
          />
          <span>
            <span className="block">すべてのリージョン</span>
            <span id={`${id}-all`} className="mt-0.5 block text-xs text-muted-foreground">
              AWS アカウントで有効なリージョンを、スキャンのたびに調べます。IAM ポリシーに account:ListRegions が必要です。
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={`${id}-mode`}
            checked={!value.all}
            onChange={() => onChange({ ...value, all: false })}
          />
          リージョンを指定
        </label>
        {!value.all && (
          <Field htmlFor={id} label="スキャンするリージョン" required hint={hint}>
            <Textarea
              id={id}
              required
              rows={3}
              value={value.text}
              onChange={(e) => onChange({ ...value, text: e.target.value })}
              placeholder="ap-northeast-1"
              spellCheck={false}
              autoCapitalize="none"
              aria-describedby={`${id}-hint`}
              className="font-mono"
            />
          </Field>
        )}
      </div>
    </fieldset>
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
  busyLabel = '保存中...',
  externalId,
}: CredentialFormProps & { externalId: string }) {
  const [roleArn, setRoleArn] = useState('')
  // 使い始めたリージョンの見落としを防ぐため、既定はすべてのリージョンにする
  const [regions, setRegions] = useState(() => awsRegionsInput(AWS_ALL_REGIONS))

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      roleArn: roleArn.trim(),
      regions: awsRegionsValue(regions),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/aws"
        label="IAM ロールの作成とセットアップ手順を見る"
      />
      <AWSExternalIdField externalId={externalId} />
      <TextField
        label="IAM ロール ARN"
        required
        value={roleArn}
        onChange={(e) => setRoleArn(e.target.value)}
        placeholder="arn:aws:iam::123456789012:role/seiton-scanner"
        className="font-mono"
        hint="seiton が AssumeRole する読み取り専用ロールの ARN。アクセスキーは預かりません"
      />
      <AWSRegionsField
        value={regions}
        onChange={setRegions}
        hint="1 行に 1 つ入力します。"
      />
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
    </form>
  )
}

type AnthropicAuthMethod = 'workload_identity' | 'admin_api_key'

/**
 * Claude の認証情報のフォーム。
 *
 * キーレス（docs/specs/spec-anthropic-keyless.md）は、有効にした環境でだけ選べる。
 * 選べない環境では認証方式を出さず、Admin API Key の入力だけにする
 */
export function AnthropicCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  busyLabel = '保存中...',
  keylessEnabled = false,
}: CredentialFormProps & { keylessEnabled?: boolean }) {
  const [authMethod, setAuthMethod] = useState<AnthropicAuthMethod | null>(keylessEnabled ? null : 'admin_api_key')
  const tenant = useTenantServiceAccount({ requireUniqueId: true })
  const [adminApiKey, setAdminApiKey] = useState('')
  const [anthropicOrganizationId, setAnthropicOrganizationId] = useState('')
  const [federationRuleId, setFederationRuleId] = useState('')

  function selectAuthMethod(method: AnthropicAuthMethod) {
    setAuthMethod(method)
    if (method === 'workload_identity') void tenant.provision()
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!authMethod) return
    // キーレス方式ではテナント SA のメールアドレスを送らない。
    // サーバがセッションの組織から解決する（confused deputy 対策）
    void onSubmit(
      authMethod === 'workload_identity'
        ? { type: 'anthropic', authMethod, anthropicOrganizationId, federationRuleId }
        : { type: 'anthropic', authMethod, adminApiKey },
    )
  }

  const canSubmit = authMethod === 'admin_api_key' || (authMethod === 'workload_identity' && tenant.serviceAccount !== null)

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {keylessEnabled && (
        <AuthMethodField
          name="anthropic-auth-method"
          value={authMethod}
          onChange={selectAuthMethod}
          options={[
            {
              value: 'workload_identity',
              label: 'キーレス（推奨）',
              description:
                'seiton のサービスアカウントを受け入れるルールを Claude Console に作って接続します。キーを作成・保管する必要がありません',
            },
            {
              value: 'admin_api_key',
              label: 'Admin API Key',
              description: 'Claude Console で発行した Admin API Key を預けます',
            },
          ]}
        />
      )}

      {authMethod === 'workload_identity' && (
        <>
          <TenantServiceAccountPanel tenant={tenant}>
            {tenant.serviceAccount?.uniqueId && (
              <AnthropicRuleGuide email={tenant.serviceAccount.email} uniqueId={tenant.serviceAccount.uniqueId} />
            )}
          </TenantServiceAccountPanel>
          {tenant.serviceAccount && (
            <>
              <TextField
                label="Organization ID"
                required
                value={anthropicOrganizationId}
                onChange={(e) => setAnthropicOrganizationId(e.target.value)}
                placeholder="12345678-90ab-cdef-1234-567890abcdef"
                className="font-mono"
                hint="Claude Console に表示される Anthropic の組織の ID"
              />
              <TextField
                label="ルール ID"
                required
                value={federationRuleId}
                onChange={(e) => setFederationRuleId(e.target.value)}
                placeholder="fdrl_..."
                className="font-mono"
              />
            </>
          )}
        </>
      )}

      {authMethod === 'admin_api_key' && (
        <>
          <DocsLink
            slug="integrations/anthropic"
            label="Admin API Key の発行とセットアップ手順を見る"
          />
          <div className="space-y-1 rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-xs text-warning">
            <p>
              Admin API Key は組織全体を操作できる最高権限級のキーです。seiton はキーの一覧取得にしか使いませんが、
              預ける前に組織の管理者と共有の可否を確認してください。
            </p>
            <p>
              Admin API は個人アカウント・Claude for Enterprise・Claude Platform on AWS では利用できません。
            </p>
          </div>
          <TextField
            label="Admin API Key"
            required
            type="password"
            value={adminApiKey}
            onChange={(e) => setAdminApiKey(e.target.value)}
            placeholder="sk-ant-admin01-..."
            className="font-mono"
            hint="通常の API キー（sk-ant-api…）ではなく、Claude Console の Settings → Admin keys で発行したキーを貼り付けてください"
          />
        </>
      )}

      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} disabled={!canSubmit} />
    </form>
  )
}

/** Claude Console で作るルールに設定する値。コピーする値と、選ぶだけの値を分けて並べる */
function AnthropicRuleGuide({ email, uniqueId }: { email: string; uniqueId: string }) {
  const copied = [
    { label: '発行元（issuer）', value: GOOGLE_IDENTITY_TOKEN_ISSUER, testId: 'anthropic-rule-issuer' },
    { label: 'audience', value: ANTHROPIC_IDENTITY_TOKEN_AUDIENCE, testId: 'anthropic-rule-audience' },
    { label: 'sub', value: uniqueId, testId: 'anthropic-rule-sub' },
    { label: 'email', value: email, testId: 'anthropic-rule-email' },
  ]
  const selected = [
    { label: 'サービスアカウントの組織ロール', value: 'admin' },
    { label: 'OAuth スコープ', value: 'org:admin' },
    { label: 'トークンの有効期間', value: '600 秒' },
    { label: 'ワークスペース', value: '1 つに限る' },
  ]
  return (
    <div className="space-y-3" data-testid="anthropic-rule-guide">
      <p className="text-sm font-medium">
        Claude Console の Workload identity → Connect workload → Google Cloud で、次の値のルールを作成してください
      </p>
      <dl className="space-y-2 text-xs">
        {copied.map((item) => (
          <div key={item.label}>
            <dt className="mb-1 text-muted-foreground">{item.label}</dt>
            <dd><CopyableValue value={item.value} testId={item.testId} /></dd>
          </div>
        ))}
        {selected.map((item) => (
          <div key={item.label} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className="font-mono">{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        サービスアカウントは seiton 専用に新しく作成し、ほかの用途のものを使い回さないでください。
      </p>
      <div className="space-y-1 text-xs text-warning">
        <p>
          sub と email は、両方とも完全一致で指定してください。「*」を使うと、無関係のサービスアカウントまで受け入れます。
        </p>
        <p>このルールは Admin API Key と同じ強さの権限を渡します。seiton は一覧の取得にだけ使います。</p>
      </div>
    </div>
  )
}

export function OpenAICredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  busyLabel = '保存中...',
}: CredentialFormProps) {
  const [adminApiKey, setAdminApiKey] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'openai',
      adminApiKey,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/openai"
        label="Admin API Key の発行とセットアップ手順を見る"
      />
      <p className="rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-xs text-warning">
        Admin API Key は組織を管理できる強い権限のキーです。seiton はキーの一覧取得にしか使いませんが、
        預ける前に組織の管理者と共有の可否を確認してください。
      </p>
      <TextField
        label="Admin API Key"
        required
        type="password"
        value={adminApiKey}
        onChange={(e) => setAdminApiKey(e.target.value)}
        placeholder="sk-admin-..."
        className="font-mono"
        hint="通常の API キー（sk-proj-… など）ではなく、OpenAI Platform の Settings → Organization → Admin keys で発行したキーを貼り付けてください"
      />
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
    </form>
  )
}

export function DevinCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  busyLabel = '保存中...',
}: CredentialFormProps) {
  const [apiKey, setApiKey] = useState('')
  const [scope, setScope] = useState<'organization' | 'enterprise'>('organization')
  const [organizationId, setOrganizationId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'devin',
      apiKey,
      ...(scope === 'organization' ? { scope, organizationId } : { scope }),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink slug="integrations/devin" label="API キーの発行とセットアップ手順を見る" />
      <TextField
        label="API キー"
        required
        type="password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder="cog_..."
        className="font-mono"
        hint="seiton 専用に作成した service user のキー"
      />
      <fieldset>
        <legend className="mb-1.5 block text-sm font-medium">
          スキャン範囲 <span className="text-danger">*</span>
        </legend>
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="devin-scan-scope"
              className="mt-0.5"
              checked={scope === 'organization'}
              onChange={() => setScope('organization')}
            />
            <span>
              1 つの組織
              <span className="mt-0.5 block text-xs text-muted-foreground">Secrets を取り込みます</span>
            </span>
          </label>
          {scope === 'organization' && (
            <Input
              type="text"
              required
              value={organizationId}
              onChange={(e) => setOrganizationId(e.target.value)}
              placeholder="org-abc123def456"
              aria-label="Organization ID"
              className="font-mono"
            />
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="devin-scan-scope"
              className="mt-0.5"
              checked={scope === 'enterprise'}
              onChange={() => setScope('enterprise')}
            />
            <span>
              Enterprise 全体
              <span className="mt-0.5 block text-xs text-muted-foreground">
                全組織の Secrets と Service User API Key を取り込みます。Devin Enterprise の契約が必要です
              </span>
            </span>
          </label>
        </div>
      </fieldset>
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
    </form>
  )
}

export function CloudflareCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  busyLabel = '保存中...',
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
      <TextField
        label="API トークン"
        required
        type="password"
        value={apiToken}
        onChange={(e) => setApiToken(e.target.value)}
        placeholder="Cloudflare ダッシュボードで発行した API トークン"
        className="font-mono"
        hint="Global API Key ではなく、スキャン用に発行した API トークンを貼り付けてください"
      />
      <TextField
        label="Account ID"
        required
        value={accountId}
        onChange={(e) => setAccountId(e.target.value)}
        placeholder="0123456789abcdef0123456789abcdef"
        className="font-mono"
        hint="スキャン対象のアカウント"
      />
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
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
  busyLabel = '保存中...',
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
      <TextField
        label="Service Account トークン"
        required
        type="password"
        value={serviceAccountToken}
        onChange={(e) => setServiceAccountToken(e.target.value)}
        placeholder="ops_..."
        className="font-mono"
        hint="スキャン対象の Vault のみに読み取り権限を付与した Service Account のトークンを貼り付けてください"
      />
      <TextField
        label="同期タグ"
        value={syncTag}
        onChange={(e) => setSyncTag(e.target.value)}
        placeholder="seiton"
        className="font-mono"
        hint="このタグを付けたアイテムが同期候補として検出されます（未入力の場合は「seiton」）"
      />
      <TextField
        label="アカウント URL"
        value={accountUrl}
        onChange={(e) => setAccountUrl(e.target.value)}
        placeholder="https://my.1password.com"
        className="font-mono"
        hint="検出したアイテムへのリンク生成に使用します（任意）"
      />
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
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
  busyLabel = '保存中...',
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
      <TextField
        label="Service Account トークン"
        required
        type="password"
        value={serviceAccountToken}
        onChange={(e) => setServiceAccountToken(e.target.value)}
        placeholder="ops_..."
        className="font-mono"
        hint="アクセスできる Vault を変更する場合も、新しく発行したトークンをここで上書きします"
      />
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
    </form>
  )
}

export function GitHubCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
  busyLabel = '保存中...',
  credentialType = 'github',
  children,
}: CredentialFormProps & {
  /** スキャン用（github）か、Issue の作成用（github_issues）か。同じ App は使い回せない */
  credentialType?: 'github' | 'github_issues'
  /** 認証情報の前に置く、種別固有の入力欄 */
  children?: React.ReactNode
}) {
  const privateKeyId = useId()
  const [appId, setAppId] = useState('')
  const [privateKey, setPrivateKey] = useState('')
  const [installationId, setInstallationId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: credentialType,
      appId,
      privateKey,
      installationId: Number(installationId),
      ...(credentialType === 'github' ? { method: 'private_key' } : {}),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug={credentialType === 'github' ? 'integrations/github' : 'integrations/github-issues'}
        label="GitHub App の作成とセットアップ手順を見る"
      />
      {children}
      <TextField
        label="App ID"
        required
        value={appId}
        onChange={(e) => setAppId(e.target.value)}
        placeholder="123456"
      />
      <Field
        htmlFor={privateKeyId}
        label="Private Key"
        required
        hint="GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください"
      >
        <Textarea
          id={privateKeyId}
          aria-describedby={`${privateKeyId}-hint`}
          required
          value={privateKey}
          onChange={(e) => setPrivateKey(e.target.value)}
          placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
          rows={4}
          className="font-mono"
        />
      </Field>
      <TextField
        label="Installation ID"
        required
        type="number"
        value={installationId}
        onChange={(e) => setInstallationId(e.target.value)}
        placeholder="12345678"
      />
      <FormSubmit error={error} isSaving={isSaving} label={submitLabel} busyLabel={busyLabel} />
    </form>
  )
}

/** Issue の作成先のリポジトリ。接続ダイアログと変更ダイアログで共通 */
export function IssueRepositoryField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <TextField
      label="リポジトリ"
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="my-org/security-tasks"
      className="font-mono"
      hint="非公開（private）のリポジトリだけを指定できます。このリポジトリを読める人は、Issue に書かれた Credential の名前や設置場所も読めます"
    />
  )
}
