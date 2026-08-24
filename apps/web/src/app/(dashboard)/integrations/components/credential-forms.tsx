'use client'

import { useState } from 'react'
import { DocsLink } from '@/components/docs-link'

type CredentialFormProps = {
  onSubmit: (data: Record<string, unknown>) => void
  isSaving: boolean
  error: string | null
  submitLabel?: string
}

export function GCPCredentialForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: CredentialFormProps) {
  const [saKeyJson, setSaKeyJson] = useState('')
  const [gcpOrgId, setGcpOrgId] = useState('')
  const [projectId, setProjectId] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      type: 'gcp',
      serviceAccountKeyJson: saKeyJson,
      organizationId: gcpOrgId || null,
      projectId: projectId || null,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DocsLink
        slug="integrations/google-cloud"
        label="サービスアカウントの作成とセットアップ手順を見る"
      />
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Organization ID
          </label>
          <input
            type="text"
            value={gcpOrgId}
            onChange={(e) => setGcpOrgId(e.target.value)}
            placeholder="123456789"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
          <p className="text-xs text-gray-400 mt-0.5">組織全体をスキャン</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Project ID
          </label>
          <input
            type="text"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            placeholder="my-project-id"
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
          <p className="text-xs text-gray-400 mt-0.5">単一プロジェクトをスキャン</p>
        </div>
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
 * AWS 接続設定フォーム。
 * AWS はキーを預からず AssumeRole で連携するため、ここで入力するのは
 * 非秘密の接続設定（ロール ARN / リージョン）であり credential ではない
 */
export function AWSConfigForm({
  onSubmit,
  isSaving,
  error,
  submitLabel = '保存する',
}: CredentialFormProps) {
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
