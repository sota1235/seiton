import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db, users, syncManagedInventory, releaseManagedInventory, type HumanActor } from '@seiton/db'
import {
  anthropicAdminKeysUrl,
  anthropicPartialKeyHint,
  cloudflareApiTokensUrl,
  devinApiSettingsUrl,
  extractServiceAccountKeyId,
  onepasswordServiceAccountsUrl,
  openaiAdminKeysUrl,
  openaiPartialKeyHint,
} from '@seiton/shared'
import { githubPrivateKeyFingerprint } from '@seiton/shared/github-private-key'
import { cloudflareApiTokenFingerprint } from '@seiton/shared/cloudflare-api-token'
import { devinApiKeyFingerprint } from '@seiton/shared/devin-api-key'
import { onepasswordServiceAccountTokenFingerprint } from '@seiton/shared/onepassword-service-account-token'
import type { CredentialPayload } from '@seiton/credentials-db'

/**
 * インテグレーション認証情報から、管理 Credential に格納する公開識別子と
 * 連携先コンソールの URL を導出する（spec-integration-credential-self-management.md §5.1）。
 *
 * 返すのは公開識別子（キー ID / フィンガープリント）のみで、秘密値は含まれない。
 */
export function extractManagedCredentialInfo(
  credential: CredentialPayload,
  options?: {
    /** 1Password のみ: config に保存された正規化済みアカウント URL（config_url の導出に使う） */
    onepasswordAccountUrl?: string | null
  },
): {
  identifierHint: string | null
  configUrl: string | null
} {
  switch (credential.type) {
    case 'gcp': {
      const projectId = credential.projectId
      const configUrl = projectId
        ? `https://console.cloud.google.com/iam-admin/serviceaccounts?project=${encodeURIComponent(projectId)}`
        : null
      // キーレス方式（impersonation）は預かるキーがないため、キー ID に相当する
      // 公開識別子を持たない。「キーを持たない SA」をインベントリ上どう表現するかは
      // Phase K3 の検討事項（docs/specs/spec-gcp-keyless.md §7）
      if (credential.authMethod === 'impersonation') {
        return { identifierHint: null, configUrl }
      }
      return {
        // SA キーの private_key_id 全文。スキャナが格納するキー ID と同じ規約（§5.7）
        identifierHint: extractServiceAccountKeyId(credential.serviceAccountKeyJson),
        configUrl,
      }
    }
    case 'github':
    case 'github_issues':
      return {
        identifierHint: githubPrivateKeyFingerprint(credential.privateKey),
        configUrl: 'https://github.com/settings/apps',
      }
    case 'cloudflare':
      return {
        // トークン値の SHA-256 フィンガープリント。トークン ID は値から導出できないため
        // ハッシュで差し替え（ローテーション）を検知する
        identifierHint: cloudflareApiTokenFingerprint(credential.apiToken),
        configUrl: cloudflareApiTokensUrl(credential.accountId),
      }
    case 'onepassword': {
      const accountUrl = options?.onepasswordAccountUrl ?? null
      return {
        // Service Account の ID はトークン値から導出できない（列挙 API もない）ため
        // Cloudflare と同様にフィンガープリントで差し替えを検知する
        identifierHint: onepasswordServiceAccountTokenFingerprint(credential.serviceAccountToken),
        configUrl: accountUrl ? onepasswordServiceAccountsUrl(accountUrl) : null,
      }
    }
    case 'anthropic':
      // キーレス方式は預かるキーがない（gcp の impersonation と同じ）
      if (credential.authMethod === 'workload_identity') return { identifierHint: null, configUrl: null }
      return {
        // Admin API Key 自身を列挙する API はなく ID を得られないため、Claude Console が
        // 表示するのと同じ部分ヒント（プレフィックス + 先頭 3 文字 + 末尾 4 文字）を格納する。
        // Console と突き合わせられ、差し替え（ローテーション）の検知にも足りる
        identifierHint: anthropicPartialKeyHint(credential.adminApiKey),
        configUrl: anthropicAdminKeysUrl(),
      }
    case 'openai':
      return {
        // キー ID は値から導出できないため、部分ヒント（プレフィックス + 末尾 4 文字）を格納する。
        // スキャナはこのヒントで、一覧に現れた自分自身のキーと突き合わせる
        identifierHint: openaiPartialKeyHint(credential.adminApiKey),
        configUrl: openaiAdminKeysUrl(),
      }
    case 'devin':
      return {
        // キーの ID は値から導出できないため、Cloudflare と同様にフィンガープリントで差し替えを検知する
        identifierHint: devinApiKeyFingerprint(credential.apiKey),
        configUrl: devinApiSettingsUrl(),
      }
  }
}

/** キーを預からない方式の認証情報か */
export function isKeylessCredential(credential: CredentialPayload): boolean {
  if (credential.type === 'gcp') return credential.authMethod === 'impersonation'
  if (credential.type === 'anthropic') return credential.authMethod === 'workload_identity'
  return false
}

/** 保存済みの接続が、キーレス方式の Anthropic か（integrations.config に公開している認証方式で見分ける） */
export function isKeylessAnthropicConfig(type: string, config: unknown): boolean {
  return (
    type === 'anthropic' &&
    (config as Record<string, unknown> | null | undefined)?.['anthropicAuthMethod'] === 'workload_identity'
  )
}

/**
 * 接続・認証情報上書き後の管理レコード同期。
 *
 * 認証情報の保存自体は完了した後に呼ばれるため、ここでの失敗は 5xx にせず
 * 呼び出し元で warning 扱いにする（次回の同期＝自己修復パスで収束する）。
 */
export async function syncManagedInventoryForIntegration(params: {
  organizationId: string
  integrationId: string
  integrationType: string
  integrationDisplayName: string
  credential: CredentialPayload
  /** integrations.config（非秘密）。1Password の config_url 導出に使う */
  integrationConfig?: Record<string, unknown> | null
  /** 接続・更新を行ったユーザー。管理レコードの管理者と監査ログの操作者になる */
  actor: HumanActor
}): Promise<void> {
  // キーレス方式は秘密を預からないため、セルフインベントリの
  // 対象外（登録すべき「預かったキー」が存在しない）。残っている管理レコードは解除する:
  // - キー方式から切り替えた場合（identifier_hint あり）は、物理キーが失効して
  //   いないため通常 Credential 化して棚卸しに残す（切断時の §5.4 と同じ扱い）
  // - キーレス接続で誤登録された実体のないレコード（identifier_hint なし）は削除する
  // 「キーを持たないテナント SA」を第一級の NHI として表現するかは
  // Phase K3 の検討事項（docs/specs/spec-gcp-keyless.md §7）
  if (isKeylessCredential(params.credential)) {
    await releaseManagedInventory({
      integrationId: params.integrationId,
      organizationId: params.organizationId,
      deleteCredential: 'phantom-only',
      actor: params.actor,
    })
    return
  }

  const config = params.integrationConfig ?? {}
  const { identifierHint, configUrl } = extractManagedCredentialInfo(params.credential, {
    onepasswordAccountUrl:
      typeof config['onepasswordAccountUrl'] === 'string' ? config['onepasswordAccountUrl'] : null,
  })

  const user = await db.query.users.findFirst({
    columns: { email: true },
    where: eq(users.id, params.actor.actorId),
  })

  await syncManagedInventory({
    organizationId: params.organizationId,
    integrationId: params.integrationId,
    integrationType: params.integrationType,
    integrationDisplayName: params.integrationDisplayName,
    identifierHint,
    credentialConfigUrl: configUrl,
    userId: params.actor.actorId,
    userEmail: user?.email ?? null,
    actor: params.actor,
  })
}

/**
 * システム管理レコードへのロック違反（409）のレスポンス変換。
 * 該当しないエラーなら null を返すので、呼び出し元で rethrow すること。
 *
 * NOTE: instanceof ではなく name / code で判定する。テストで `@seiton/db` を
 * モックしたルートからも呼ばれるため、クラス参照に依存させない
 */
export function managedInventoryErrorResponse(err: unknown): NextResponse | null {
  if (
    err instanceof Error &&
    err.name === 'ManagedInventoryError' &&
    (err as { code?: unknown }).code === 'MANAGED_BY_INTEGRATION'
  ) {
    const integrationId = (err as { integrationId?: unknown }).integrationId
    return NextResponse.json(
      {
        error: err.message,
        code: 'MANAGED_BY_INTEGRATION',
        integrationId: typeof integrationId === 'string' ? integrationId : null,
      },
      { status: 409 },
    )
  }
  return null
}
