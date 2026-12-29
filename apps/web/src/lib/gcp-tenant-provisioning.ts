import { GoogleAuth } from 'google-auth-library'
import {
  buildServiceAccountEmail,
  buildTenantServiceAccountId,
  normalizeGCPServiceAccountEmail,
} from '@seiton/shared/gcp-service-account-email'
import {
  findTenantServiceAccount,
  hasOtherTenantServiceAccountIntegrations,
  markTenantServiceAccountDisabled,
  recordTenantServiceAccount,
  type GCPTenantServiceAccount,
} from '@seiton/db'

/**
 * キーレス連携のテナント SA プロビジョニング
 * （docs/specs/spec-gcp-keyless.md 案 B / Phase K2、docs/specs/spec-anthropic-keyless.md）。
 *
 * seiton 側のエージェントプロジェクトに、seiton の組織ごと 1 つの SA を払い出す。
 * 顧客はこの SA に閲覧ロールを付与する（Anthropic では、この SA を受け入れるルールを作る）だけで
 * 接続でき、キーはどこにも生成されない。
 *
 * 認証は ADC に委ねる（Cloud Run では実行 SA のメタデータサーバ経由）。実行 SA には
 * エージェントプロジェクトに対する `roles/iam.serviceAccountAdmin` が必要で、
 * これは terraform（sota1235_terraform の seiton-agents-* root）で付与済み。
 * 権限をエージェントプロジェクトに閉じているため、seiton 内部の SA には影響しない。
 */

const IAM_API_BASE = 'https://iam.googleapis.com/v1'
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform'

export type TenantProvisioningErrorCode =
  /** GCP_AGENTS_PROJECT_ID が未設定（キーレス連携が有効化されていない環境） */
  | 'NOT_CONFIGURED'
  /** 組織 ID から SA の account_id を導出できない */
  | 'INVALID_ORGANIZATION_ID'
  /** IAM API の呼び出しに失敗した */
  | 'PROVISIONING_FAILED'

export class TenantProvisioningError extends Error {
  constructor(
    message: string,
    public readonly code: TenantProvisioningErrorCode,
  ) {
    super(message)
    this.name = 'TenantProvisioningError'
  }
}

/** エージェントプロジェクト ID。未設定ならキーレス連携は提供しない */
export function getAgentsProjectId(): string | null {
  return process.env['GCP_AGENTS_PROJECT_ID']?.trim() || null
}

/** Google Cloud のキーレス連携が利用できる環境か */
export function isKeylessGCPEnabled(): boolean {
  return getAgentsProjectId() !== null
}

/**
 * Anthropic のキーレス連携が利用できる環境か（接続 UI の方式選択の出し分けにも使う）。
 *
 * 実際の Anthropic 組織での確認（docs/specs/spec-anthropic-keyless.md §8 の Phase A0）が
 * 済むまでは、環境変数で明示的に有効にした環境だけに出す
 */
export function isKeylessAnthropicEnabled(): boolean {
  return process.env['ANTHROPIC_KEYLESS_ENABLED']?.trim() === 'true' && getAgentsProjectId() !== null
}

/**
 * キーレス連携が構成されていない環境で返すユーザー向けメッセージ。
 * 発行 API（503）と保存 API（resolveTenantServiceAccountEmail）で共用する
 */
export const KEYLESS_UNAVAILABLE_MESSAGE =
  'この環境ではキーレス連携を利用できません。キーを使う認証方式で接続してください。'

let cachedAuth: GoogleAuth | null = null

function getAuth(): GoogleAuth {
  cachedAuth ??= new GoogleAuth({ scopes: [CLOUD_PLATFORM_SCOPE] })
  return cachedAuth
}

/** テスト用に ADC のキャッシュを捨てる */
export function resetGCPAuthForTest(): void {
  cachedAuth = null
}

async function callIAMApi(
  path: string,
  init: { method: string; body?: unknown },
): Promise<{ ok: true; body: unknown } | { ok: false; status: number; body: unknown }> {
  const token = await getAuth().getAccessToken()
  if (!token) {
    throw new TenantProvisioningError(
      'Google Cloud の認証情報を取得できませんでした',
      'PROVISIONING_FAILED',
    )
  }

  const res = await fetch(`${IAM_API_BASE}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })

  // エラー応答が JSON とは限らない（プロキシの HTML 等）ため、パース失敗は握る
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }

  if (!res.ok) return { ok: false, status: res.status, body }
  return { ok: true, body }
}

/**
 * 組織のテナント SA を発行する（既にあれば再利用する）。
 *
 * 冪等性は 3 段構えで担保する。
 * 1. 台帳に active な行があればそれを返す（IAM API を呼ばない）
 * 2. IAM API が 409（ALREADY_EXISTS）を返したら、既存の SA を取り込む。
 *    切断で台帳を disabled にしたあとの再接続や、台帳の書き込みだけ失敗した
 *    ケースでもここで回復できる
 * 3. 成功時は台帳に upsert する（再接続時は active に戻る）
 *
 * 無効化済みの SA を再利用する場合は GCP 側の enable も行う。
 */
export async function provisionTenantServiceAccount(
  organizationId: string,
): Promise<GCPTenantServiceAccount> {
  const agentsProjectId = getAgentsProjectId()
  if (!agentsProjectId) {
    throw new TenantProvisioningError(
      'キーレス連携が利用できません（GCP_AGENTS_PROJECT_ID が未設定です）',
      'NOT_CONFIGURED',
    )
  }

  const existing = await findTenantServiceAccount(organizationId)
  if (existing && existing.status === 'active' && existing.agentsProjectId === agentsProjectId) {
    // 台帳が active でも GCP 側では無効のことがある（切断時に IAM の :disable だけ成功して
    // 台帳の書き込みが失敗した場合や、コンソールでの手動無効化）。enable は冪等なので
    // 再利用時にも毎回呼び、そのズレをここで自己修復する
    await enableServiceAccount(agentsProjectId, existing.email)
    if (existing.uniqueId) return existing
    const uniqueId = await fetchUniqueId(agentsProjectId, existing.email)
    if (!uniqueId) return existing
    return recordTenantServiceAccount({
      organizationId,
      agentsProjectId,
      accountId: existing.accountId,
      email: existing.email,
      uniqueId,
    })
  }

  const accountId = buildTenantServiceAccountId(organizationId)
  if (!accountId) {
    throw new TenantProvisioningError(
      'この組織ではキーレス連携を利用できません',
      'INVALID_ORGANIZATION_ID',
    )
  }

  const email = buildServiceAccountEmail(accountId, agentsProjectId)
  // 生成した値が SA メールとして妥当であることを保証する（保存前の最後の砦）
  if (normalizeGCPServiceAccountEmail(email) !== email) {
    throw new TenantProvisioningError(
      'サービスアカウントのメールアドレスを組み立てられませんでした',
      'PROVISIONING_FAILED',
    )
  }

  const created = await callIAMApi(`/projects/${agentsProjectId}/serviceAccounts`, {
    method: 'POST',
    body: {
      accountId,
      serviceAccount: {
        displayName: `seiton tenant ${organizationId}`,
        description: 'seiton のキーレス連携でスキャンに使用するテナント専用サービスアカウント',
      },
    },
  })

  if (!created.ok && created.status !== 409) {
    // GCP のエラー本文には SA 名やプロジェクト ID が含まれうるためログにのみ出し、
    // 呼び出し元には原因の分かる固定文言を返す
    console.error('[gcp-tenant-provisioning] SA の作成に失敗しました', {
      status: created.status,
      body: created.body,
    })
    throw new TenantProvisioningError(
      'テナント用サービスアカウントの作成に失敗しました',
      'PROVISIONING_FAILED',
    )
  }

  // 既存 SA の再利用（この時点で ok でないのは 409 のみ）と、切断で無効化した SA の
  // 再接続では enable が必要になる。新規作成の直後は定義上有効なので省略する
  if (!created.ok) {
    await enableServiceAccount(agentsProjectId, email)
  }

  const uniqueId = created.ok ? readUniqueId(created.body) : await fetchUniqueId(agentsProjectId, email)
  return recordTenantServiceAccount({ organizationId, agentsProjectId, accountId, email, uniqueId })
}

/** IAM API の ServiceAccount から一意の ID（数字）を取り出す */
function readUniqueId(body: unknown): string | null {
  const uniqueId = (body as { uniqueId?: unknown } | null)?.uniqueId
  return typeof uniqueId === 'string' && /^\d{1,30}$/.test(uniqueId) ? uniqueId : null
}

/**
 * 作成済みの SA の一意の ID を取得する。
 *
 * この ID は Google Cloud の接続には要らないため、失敗しても発行は成功させて null を返す。
 * 必要とする Anthropic の接続フォームが、null のときに再試行を案内する
 */
async function fetchUniqueId(agentsProjectId: string, email: string): Promise<string | null> {
  try {
    const res = await callIAMApi(
      `/projects/${agentsProjectId}/serviceAccounts/${encodeURIComponent(email)}`,
      { method: 'GET' },
    )
    if (res.ok) return readUniqueId(res.body)
    console.error('[gcp-tenant-provisioning] SA の一意の ID を取得できませんでした', {
      status: res.status,
      body: res.body,
    })
  } catch (err) {
    console.error('[gcp-tenant-provisioning] SA の一意の ID を取得できませんでした', err)
  }
  return null
}

async function enableServiceAccount(agentsProjectId: string, email: string): Promise<void> {
  const res = await callIAMApi(
    `/projects/${agentsProjectId}/serviceAccounts/${encodeURIComponent(email)}:enable`,
    { method: 'POST', body: {} },
  )
  if (!res.ok) {
    console.error('[gcp-tenant-provisioning] SA の有効化に失敗しました', {
      status: res.status,
      body: res.body,
    })
    throw new TenantProvisioningError(
      'テナント用サービスアカウントの有効化に失敗しました',
      'PROVISIONING_FAILED',
    )
  }
}

/**
 * 組織のテナント SA を無効化する（削除はしない）。
 *
 * テナント SA を使う接続が組織に 0 件になったときに呼ぶ。削除しないのは、SA を削除すると
 * 30 日間は同じ名前で再作成できず、誤って切断した場合に再接続できなくなるため。
 * 無効化であればアクセスは即時に止まり、再接続時は enable で戻せる。
 *
 * 切断そのものは成功させたいので、失敗しても例外にせず false を返す
 * （台帳は active のまま残り、次回の接続時に enable される）。
 */
export async function disableTenantServiceAccount(organizationId: string): Promise<boolean> {
  const agentsProjectId = getAgentsProjectId()
  if (!agentsProjectId) return false

  const existing = await findTenantServiceAccount(organizationId)
  if (!existing || existing.status === 'disabled') return false

  try {
    const res = await callIAMApi(
      `/projects/${existing.agentsProjectId}/serviceAccounts/${encodeURIComponent(existing.email)}:disable`,
      { method: 'POST', body: {} },
    )
    if (!res.ok) {
      console.error('[gcp-tenant-provisioning] SA の無効化に失敗しました', {
        status: res.status,
        body: res.body,
      })
      return false
    }
  } catch (err) {
    console.error('[gcp-tenant-provisioning] SA の無効化に失敗しました', err)
    return false
  }

  await markTenantServiceAccountDisabled(organizationId)
  return true
}

/**
 * テナント SA を使う接続が、対象の接続のほかになければ無効化する。
 *
 * 切断や認証情報の変更を終えたあとに呼ぶ。本体の処理は済んでいるため、失敗しても例外にしない。
 */
export async function disableTenantServiceAccountIfUnused(
  organizationId: string,
  integrationId: string,
): Promise<void> {
  try {
    if (await hasOtherTenantServiceAccountIntegrations(organizationId, integrationId)) return
    await disableTenantServiceAccount(organizationId)
  } catch (err) {
    console.error('[gcp-tenant-provisioning] テナント SA の無効化に失敗しました', err)
  }
}
