import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import {
  MANAGED_NOTE_SYSTEM_KEY,
  MANAGED_NOTE_DEFAULT_TITLE,
  MANAGED_NOTE_DEFAULT_DESCRIPTION,
  MANAGED_NOTE_DEFAULT_BODY,
  MANAGED_CREDENTIAL_DEFAULT_SENSITIVITY,
  MANAGED_CREDENTIAL_DEFAULT_ROTATION_PERIOD_DAYS,
  MANAGED_LOCATION_NOTE,
  openaiKeyHintsMatch,
  toCredentialName,
} from '@seiton/shared'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { credentialAdmins } from '../schema/credential-admins'
import { locationAdmins } from '../schema/location-admins'
import { nhiLinks } from '../schema/nhi-links'
import { notes } from '../schema/notes'
import { noteCredentials } from '../schema/note-credentials'
import { noteAdmins } from '../schema/note-admins'
import { integrations } from '../schema/integrations'
import { users } from '../schema/users'
import { servicePresets } from '../schema/service-presets'
import { createAuditLog } from '../audit-log-helper'
import type { NonSlackActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { LOCATION_TYPE_KEYS } from '../location-type-keys'
import {
  activatePreset,
  resolveLocationType,
  resolveServiceKeyType,
  ServiceConfigError,
} from './service-config-service'

/**
 * インテグレーション認証情報のセルフインベントリ（自動管理）。
 * spec-integration-credential-self-management.md 参照。
 *
 * 接続時に預かった認証情報を表す Credential / Location / システムノートを
 * 自動生成・自動維持し、接続中はライフサイクル操作をロックする。
 *
 * 重要: 認証情報の値（秘密鍵・SA キー JSON 等）はこのレイヤに渡さないこと。
 * 受け取るのは公開識別子（キー ID / フィンガープリント）のみ。
 */

export class ManagedInventoryError extends Error {
  constructor(
    message: string,
    public readonly code: 'MANAGED_BY_INTEGRATION',
    public readonly integrationId: string,
  ) {
    super(message)
    this.name = 'ManagedInventoryError'
  }
}

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]


/**
 * インテグレーション種別 → 管理 Credential の service / keyType / purpose の対応。
 * 秘密情報を預かるインテグレーションを追加したら、ここにも追加すること。
 * （aws は IAM ロール ARN ベースでキーを預からないため対象外）
 */
const MANAGED_CREDENTIAL_DEFS: Record<
  string,
  { serviceName: string; keyTypeName: string; purpose: string }
> = {
  gcp: {
    serviceName: 'Google Cloud',
    keyTypeName: 'Service Account Key',
    purpose: 'seiton の Google Cloud 連携（自動スキャン）に使用',
  },
  github: {
    serviceName: 'GitHub',
    keyTypeName: 'GitHub App Private Key',
    purpose: 'seiton の GitHub 連携（自動スキャン）に使用',
  },
  github_issues: {
    serviceName: 'GitHub',
    keyTypeName: 'GitHub App Private Key',
    purpose: 'seiton の GitHub Issues 連携（Issue の作成）に使用',
  },
  // NOTE: keyType はユーザートークン・アカウントトークンのどちらを預けても成立する
  // 汎用の「API Token」。スキャナが列挙するアカウントトークンは「Account API Token」
  // として別 keyType で登録されるため、identifier_hint（こちらはフィンガープリント、
  // スキャナ側はトークン ID）の規約差で誤って同一視されることはない
  cloudflare: {
    serviceName: 'Cloudflare',
    keyTypeName: 'API Token',
    purpose: 'seiton の Cloudflare 連携（自動スキャン）に使用',
  },
  // NOTE: スキャナが列挙するのは Vault 内アイテム（Location のみ）で、Service Account の
  // 列挙 API は存在しないため、Cloudflare のような自己除外ロジックは不要
  //（spec-integration-1password.md §6.2）
  onepassword: {
    serviceName: '1Password',
    keyTypeName: 'Service Account Token',
    purpose: 'seiton の 1Password 連携（自動スキャン）に使用',
  },
  // NOTE: スキャナが列挙するのは通常の API キー（keyType「API Key」）で、Admin API Key 自身を
  // 列挙する API は存在しないため、Cloudflare のような自己除外ロジックは不要
  anthropic: {
    serviceName: 'Claude',
    keyTypeName: 'Admin API Key',
    purpose: 'seiton の Claude 連携（自動スキャン）に使用',
  },
  // NOTE: スキャナは Admin API Key も列挙するため、預かったキー自身も一覧に現れる。
  // 識別ヒントでこの管理行と突き合わせて二重登録を防ぐ（jobs/scanner/src/openai.ts）
  openai: {
    serviceName: 'OpenAI',
    keyTypeName: 'Admin API Key',
    purpose: 'seiton の OpenAI 連携（自動スキャン）に使用',
  },
  // NOTE: スキャナが列挙する service user のキーと同じ keyType だが、identifier_hint は
  // こちらがフィンガープリント、スキャナ側がキー ID なので同一視されない。二重登録は
  // スキャナが自身の service user のキーを新規登録しないことで防ぐ（devin.ts）
  devin: {
    serviceName: 'Devin',
    keyTypeName: 'Service User API Key',
    purpose: 'seiton の Devin 連携（自動スキャン）に使用',
  },
}

/**
 * ロック判定: 対象がシステム管理レコードなら 409 相当のエラーを投げる。
 * managed_integration_id は解除（release）時に必ずクリアされるため、
 * セットされている = 参照先インテグレーションが接続中である。
 */
export async function assertNotManagedByIntegration(
  managedIntegrationId: string | null | undefined,
  operationLabel: string,
): Promise<void> {
  if (managedIntegrationId === null || managedIntegrationId === undefined) return

  const integration = await db.query.integrations.findFirst({
    columns: { id: true, displayName: true },
    where: eq(integrations.id, managedIntegrationId),
  })
  const name = integration?.displayName ?? managedIntegrationId

  throw new ManagedInventoryError(
    `インテグレーション「${name}」の接続中は${operationLabel}できません。先にインテグレーションを切断してください。`,
    'MANAGED_BY_INTEGRATION',
    managedIntegrationId,
  )
}

export type SyncManagedInventoryParams = {
  organizationId: string
  integrationId: string
  integrationType: string
  integrationDisplayName: string
  /**
   * 公開識別子（gcp: SA キーの private_key_id 全文 / github: 秘密鍵フィンガープリント）。
   * スキャナが SA キー Credential に格納するキー ID と同じ規約（§5.7）。
   * null の場合は識別子不明として扱い、ローテーション判定を行わない
   */
  identifierHint: string | null
  /** Credential の config_url（連携先コンソールの URL）。不明なら null */
  credentialConfigUrl?: string | null
  /** 接続操作を行ったユーザー。system 同期・バックフィルでは null */
  userId?: string | null
  /** 接続操作を行ったユーザーのメールアドレス（Location の setter_email 用） */
  userEmail?: string | null
  actor: NonSlackActor
}

export type SyncManagedInventoryResult = {
  credentialId: string
  locationId: string
  noteId: string
  outcome: 'created' | 'adopted' | 'rotated' | 'repaired'
}

/**
 * 管理レコード（Credential / Location / システムノート）を現在の認証情報と同期する。
 *
 * すべての経路（接続・認証情報上書き・GitHub 起動時同期・バックフィル）から
 * この関数を呼ぶ。状態に応じて生成・採用・ローテーション・自己修復のいずれかを行い、
 * 冪等に収束する（§5.1・§5.2・§5.6）。
 */
export async function syncManagedInventory(
  params: SyncManagedInventoryParams,
): Promise<SyncManagedInventoryResult | null> {
  const def = MANAGED_CREDENTIAL_DEFS[params.integrationType]
  if (!def) return null

  const keyType = await resolveServiceKeyType(
    params.organizationId,
    def.serviceName,
    def.keyTypeName,
  )
  if (!keyType) {
    // 接続フローでは autoActivateForIntegration が先に有効化しているため通常起きない。
    // 起きた場合も接続自体は成立させ、次回の同期（自己修復パス）に任せる
    console.warn(
      `[managed-inventory] service/keyType "${def.serviceName}/${def.keyTypeName}" could not be resolved, skipping managed record sync`,
    )
    return null
  }

  const seitonType = await resolveSeitonLocationType(params.organizationId, params.actor)
  if (!seitonType) {
    console.warn(
      '[managed-inventory] seiton location type could not be resolved, skipping managed record sync',
    )
    return null
  }

  return db.transaction(async (tx) => {
    const existingManaged = await tx.query.identityCredentials.findFirst({
      where: and(
        eq(identityCredentials.managedIntegrationId, params.integrationId),
        eq(identityCredentials.organizationId, params.organizationId),
      ),
    })

    let credentialId: string
    let outcome: SyncManagedInventoryResult['outcome']

    if (!existingManaged) {
      // 生成: 同一キーの既存行（スキャナ製等）があれば採用、なければ新規作成（§5.1）
      const adopted = await adoptOrCreateManagedCredential(tx, params, def, keyType)
      credentialId = adopted.credentialId
      outcome = adopted.adopted ? 'adopted' : 'created'
    } else if (
      params.identifierHint !== null &&
      existingManaged.identifierHint !== null &&
      existingManaged.identifierHint !== params.identifierHint
    ) {
      // ローテーション: 行 = 物理キー。旧行を解放し、新キーの行を採用 or 作成する（§5.2）
      credentialId = await rotateManagedCredential(tx, params, def, keyType, existingManaged)
      outcome = 'rotated'
    } else {
      // 自己修復: hint の補完（バックフィル直後等）と configUrl の追随のみ
      const updates: Partial<typeof identityCredentials.$inferInsert> = {}
      if (existingManaged.identifierHint === null && params.identifierHint !== null) {
        updates.identifierHint = params.identifierHint
      }
      const nextConfigUrl = params.credentialConfigUrl ?? null
      if (nextConfigUrl !== null && existingManaged.configUrl !== nextConfigUrl) {
        updates.configUrl = nextConfigUrl
      }
      if (Object.keys(updates).length > 0) {
        updates.updatedAt = new Date()
        await tx
          .update(identityCredentials)
          .set(updates)
          .where(eq(identityCredentials.id, existingManaged.id))
      }
      credentialId = existingManaged.id
      outcome = 'repaired'
    }

    const locationId = await ensureManagedLocation(tx, params, seitonType)
    await ensureLink(tx, params, credentialId, locationId)
    const noteId = await ensureSystemNote(tx, params, credentialId)

    if (outcome !== 'repaired') {
      await createAuditLog(
        {
          organizationId: params.organizationId,
          actor: params.actor,
          action:
            outcome === 'rotated'
              ? AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_UPDATE
              : AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_CREATE,
          resourceType: RESOURCE_TYPES.INTEGRATION,
          resourceId: params.integrationId,
          before: outcome === 'rotated' ? { credentialId: existingManaged!.id } : null,
          after: { credentialId, locationId, noteId, outcome },
        },
        tx,
      )
    }

    return { credentialId, locationId, noteId, outcome }
  })
}

/**
 * seiton プリセットの Location タイプを解決する。未有効化なら有効化してから解決する。
 */
async function resolveSeitonLocationType(
  organizationId: string,
  actor: NonSlackActor,
): Promise<{ serviceId: string; typeId: string } | null> {
  const resolved = await resolveLocationType(
    organizationId,
    LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE,
  )
  if (resolved) return resolved

  const preset = await db.query.servicePresets.findFirst({
    where: eq(servicePresets.name, 'seiton'),
  })
  if (!preset) return null

  try {
    await activatePreset(organizationId, preset.id, actor)
  } catch (err) {
    // 既に有効（無効化→再有効化の競合等）なら解決だけやり直す
    if (!(err instanceof ServiceConfigError && err.code === 'DUPLICATE')) {
      throw err
    }
  }

  return resolveLocationType(
    organizationId,
    LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE,
  )
}

/**
 * 管理 Location の識別子。画面（Location 詳細の見出し・一覧）にそのまま出るため、
 * インテグレーションの表示名をもとに人が読める文字列にする。
 * 一意性は `managed_integration_id` の UNIQUE で担保されており識別子には依存しない。
 * 表示名の変更には ensureManagedLocation / renameIntegration が追随させる
 */
/**
 * 管理 Credential の config_url（連携先コンソールへのリンク）だけを更新する。
 *
 * 1Password のように config_url が integrations.config 由来（アカウント URL）の
 * インテグレーションでは、config の変更（PATCH /api/integrations/[id]）時に
 * 認証情報の再保存を経由しないため、ここで追随させる（spec-integration-1password.md §6.2）。
 * 対象の管理 Credential が存在しない場合（認証情報未設定等）は何もしない。
 */
export async function updateManagedCredentialConfigUrl(params: {
  integrationId: string
  organizationId: string
  configUrl: string | null
}): Promise<void> {
  await db
    .update(identityCredentials)
    .set({ configUrl: params.configUrl, updatedAt: new Date() })
    .where(
      and(
        eq(identityCredentials.managedIntegrationId, params.integrationId),
        eq(identityCredentials.organizationId, params.organizationId),
      ),
    )
}

export function buildManagedLocationIdentifier(integrationDisplayName: string): string {
  // identity_locations.identifier は varchar(500)。表示名は varchar(200) なので収まる
  return `seiton / ${integrationDisplayName}`
}

/** 管理 Location の path。表示名が変わっても壊れないアプリ内の位置を示す */
export function buildManagedLocationPath(integrationId: string): string {
  return `integrations/${integrationId}`
}

/** 管理 Credential の自動生成名。どのインテグレーションの認証情報かを一覧で見分けられるようにする */
function managedCredentialName(params: SyncManagedInventoryParams): string | null {
  return toCredentialName(`seiton 連携: ${params.integrationDisplayName}`)
}

/** スキャナ生成のデフォルト値のまま（人手の enrichment が入っていない）行か */
function isScannerDefaultRow(row: typeof identityCredentials.$inferSelect): boolean {
  return row.enrichmentSource === 'scanner' && row.enrichedBy === null
}

/**
 * 預かったキーと同じキーを表す既存行を探す。スキャナの重複排除と同じ
 * (organization_id, key_type_id, identifier_hint) で同定する（§5.7）
 */
async function findAdoptableCredential(
  tx: Tx,
  params: SyncManagedInventoryParams,
  keyTypeId: string,
): Promise<typeof identityCredentials.$inferSelect | undefined> {
  const { identifierHint } = params
  if (!identifierHint) return undefined
  const adoptable = [
    eq(identityCredentials.organizationId, params.organizationId),
    eq(identityCredentials.keyTypeId, keyTypeId),
    isNull(identityCredentials.managedIntegrationId),
  ]

  // OpenAI のスキャナは API が返す伏せ字をヒントにするため、値から導出したヒントとは見える範囲が違い得る
  if (params.integrationType === 'openai') {
    const rows = await tx.query.identityCredentials.findMany({
      where: and(...adoptable, isNotNull(identityCredentials.identifierHint)),
    })
    return rows.find((row) => openaiKeyHintsMatch(row.identifierHint!, identifierHint))
  }

  return tx.query.identityCredentials.findFirst({
    where: and(...adoptable, eq(identityCredentials.identifierHint, identifierHint)),
  })
}

async function adoptOrCreateManagedCredential(
  tx: Tx,
  params: SyncManagedInventoryParams,
  def: { purpose: string },
  keyType: { serviceId: string; keyTypeId: string },
): Promise<{ credentialId: string; adopted: boolean; adoptedRowWasScannerDefault: boolean }> {
  const now = new Date()

  // 同一キーの既存行（典型例: スキャナが先に検出していた行）を探す。
  // 他のインテグレーションが管理中の行は採用しない（同じキーを複数のインテグレーションに
  // 設定した場合に管理行を横取りし合わないため。その場合は同一キーでも別行を作る）
  const existing = await findAdoptableCredential(tx, params, keyType.keyTypeId)

  if (existing) {
    // 採用: 人手で入力済みのメタデータは保持し、スキャナ生成のデフォルト値のみ上書きする。
    // 過去にアーカイブされていた行でも、seiton が現に使用中のキーになるため active へ戻す
    const overwrite = isScannerDefaultRow(existing)
    await tx
      .update(identityCredentials)
      .set({
        managedIntegrationId: params.integrationId,
        // 以後の同期が「別のキーに差し替わった」と誤認しないよう、導出したヒントに揃える
        identifierHint: params.identifierHint,
        status: 'active',
        // 名前は未設定のときだけ補う（スキャナが付けた名前・ユーザーが付けた名前は保持する）
        ...(existing.name === null ? { name: managedCredentialName(params) } : {}),
        ...(overwrite
          ? {
              purpose: def.purpose,
              sensitivityLevel: MANAGED_CREDENTIAL_DEFAULT_SENSITIVITY,
              rotationPeriodDays: MANAGED_CREDENTIAL_DEFAULT_ROTATION_PERIOD_DAYS,
            }
          : {}),
        ...(typeof params.credentialConfigUrl === 'string'
          ? { configUrl: params.credentialConfigUrl }
          : {}),
        ...(existing.ownerUserId === null && params.userId
          ? { ownerUserId: params.userId }
          : {}),
        ...(existing.lastRotatedAt === null ? { lastRotatedAt: now } : {}),
        updatedAt: now,
      })
      .where(eq(identityCredentials.id, existing.id))

    return { credentialId: existing.id, adopted: true, adoptedRowWasScannerDefault: overwrite }
  }

  const credentialId = createId()
  await tx.insert(identityCredentials).values({
    id: credentialId,
    organizationId: params.organizationId,
    serviceId: keyType.serviceId,
    keyTypeId: keyType.keyTypeId,
    // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重する）
    name: managedCredentialName(params),
    purpose: def.purpose,
    sensitivityLevel: MANAGED_CREDENTIAL_DEFAULT_SENSITIVITY,
    rotationPeriodDays: MANAGED_CREDENTIAL_DEFAULT_ROTATION_PERIOD_DAYS,
    lastRotatedAt: now,
    ownerUserId: params.userId ?? null,
    identifierHint: params.identifierHint,
    configUrl: params.credentialConfigUrl ?? null,
    managedIntegrationId: params.integrationId,
    enrichmentSource: 'integration',
    enrichedBy: null,
  })

  await createAuditLog(
    {
      organizationId: params.organizationId,
      actor: params.actor,
      action: AUDIT_ACTIONS.CREDENTIAL_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: credentialId,
      after: {
        serviceId: keyType.serviceId,
        keyTypeId: keyType.keyTypeId,
        managedIntegrationId: params.integrationId,
      },
    },
    tx,
  )

  if (params.userId) {
    await insertCredentialAdminsWithAudit(tx, {
      organizationId: params.organizationId,
      credentialId,
      userIds: [params.userId],
      actor: params.actor,
    })
  }

  return { credentialId, adopted: false, adoptedRowWasScannerDefault: false }
}

/**
 * credential_admins の登録と CREDENTIAL_ADMIN_ADD 監査ログの記録。
 * どの作成経路でも Credential 履歴の見え方が同じになるよう、
 * credential-service の insertCredentialAdminsInTx と同じ粒度で記録する
 * （循環 import を避けるためここに複製している）
 */
async function insertCredentialAdminsWithAudit(
  tx: Tx,
  params: {
    organizationId: string
    credentialId: string
    userIds: string[]
    actor: NonSlackActor
  },
): Promise<void> {
  if (params.userIds.length === 0) return

  await tx.insert(credentialAdmins).values(
    params.userIds.map((userId) => ({ id: createId(), credentialId: params.credentialId, userId })),
  )

  for (const userId of params.userIds) {
    await createAuditLog(
      {
        organizationId: params.organizationId,
        actor: params.actor,
        action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: params.credentialId,
        after: { userId },
      },
      tx,
    )
  }
}

/** purpose 末尾に付記を追加する（varchar(500) を超えないよう本文側を切り詰める） */
function appendPurposeNote(purpose: string | null, note: string): string {
  const base = purpose ?? ''
  const max = 500
  if (base.length + note.length <= max) return base + note
  return base.slice(0, Math.max(0, max - note.length - 1)) + '…' + note
}

/**
 * ローテーション（§5.2）: 行 = 物理キー。
 * 旧管理 Credential を解放して残し、新キーの Credential を採用 or 作成する。
 */
async function rotateManagedCredential(
  tx: Tx,
  params: SyncManagedInventoryParams,
  def: { purpose: string },
  keyType: { serviceId: string; keyTypeId: string },
  oldCredential: typeof identityCredentials.$inferSelect,
): Promise<string> {
  const now = new Date()
  const dateLabel = now.toISOString().slice(0, 10)

  // 旧行を先に解放する（managed_integration_id の一意制約のため、新行より先にクリアが必要）
  await tx
    .update(identityCredentials)
    .set({
      managedIntegrationId: null,
      purpose: appendPurposeNote(
        oldCredential.purpose,
        `（ローテーション済み: ${dateLabel}。旧キーが連携先に残っていれば失効してください）`,
      ),
      updatedAt: now,
    })
    .where(eq(identityCredentials.id, oldCredential.id))

  const { credentialId: newCredentialId, adopted, adoptedRowWasScannerDefault } =
    await adoptOrCreateManagedCredential(tx, params, def, keyType)

  // メタデータの引き継ぎ: 新規作成時、および採用行がスキャナ生成のデフォルト値のままの
  // 場合は旧行の値をコピーする（採用行に人手入力済みの値があればそちらを優先）。
  // 新しいキーを預けた時刻（lastRotatedAt = now）は分岐によらず必ず記録する（§5.2）
  const newCredential = await tx.query.identityCredentials.findFirst({
    where: eq(identityCredentials.id, newCredentialId),
  })
  const inherit: Partial<typeof identityCredentials.$inferInsert> = {
    lastRotatedAt: now,
  }
  if (newCredential && (!adopted || adoptedRowWasScannerDefault)) {
    inherit.sensitivityLevel = oldCredential.sensitivityLevel
    inherit.rotationPeriodDays = oldCredential.rotationPeriodDays
    if (newCredential.ownerUserId === null && oldCredential.ownerUserId !== null) {
      inherit.ownerUserId = oldCredential.ownerUserId
    }
    if (newCredential.ownerTeamId === null && oldCredential.ownerTeamId !== null) {
      inherit.ownerTeamId = oldCredential.ownerTeamId
    }
  }
  await tx
    .update(identityCredentials)
    .set({ ...inherit, updatedAt: now })
    .where(eq(identityCredentials.id, newCredentialId))

  // 管理者を旧行からコピーする（既に付いている管理者と重複しないように）
  const oldAdmins = await tx.query.credentialAdmins.findMany({
    columns: { userId: true },
    where: eq(credentialAdmins.credentialId, oldCredential.id),
  })
  if (oldAdmins.length > 0) {
    const newAdmins = await tx.query.credentialAdmins.findMany({
      columns: { userId: true },
      where: eq(credentialAdmins.credentialId, newCredentialId),
    })
    const existingUserIds = new Set(newAdmins.map((a) => a.userId))
    const toCopy = oldAdmins.filter((a) => !existingUserIds.has(a.userId))
    if (toCopy.length > 0) {
      await insertCredentialAdminsWithAudit(tx, {
        organizationId: params.organizationId,
        credentialId: newCredentialId,
        userIds: toCopy.map((a) => a.userId),
        actor: params.actor,
      })
    }
  }

  // seiton Location とのリンクを旧行から外す（新行へのリンクは呼び出し元の ensureLink が張る）
  const managedLocation = await tx.query.identityLocations.findFirst({
    columns: { id: true },
    where: eq(identityLocations.managedIntegrationId, params.integrationId),
  })
  if (managedLocation) {
    await tx
      .delete(nhiLinks)
      .where(
        and(
          eq(nhiLinks.credentialId, oldCredential.id),
          eq(nhiLinks.locationId, managedLocation.id),
        ),
      )
  }

  return newCredentialId
}

async function ensureManagedLocation(
  tx: Tx,
  params: SyncManagedInventoryParams,
  seitonType: { serviceId: string; typeId: string },
): Promise<string> {
  const existing = await tx.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.managedIntegrationId, params.integrationId),
      eq(identityLocations.organizationId, params.organizationId),
    ),
  })

  const identifier = buildManagedLocationIdentifier(params.integrationDisplayName)
  const path = buildManagedLocationPath(params.integrationId)

  if (existing) {
    // 表示名の追随と soft-delete からの復元（通常起きないが自己修復として）
    if (
      existing.identifier !== identifier ||
      existing.path !== path ||
      existing.archivedAt !== null
    ) {
      await tx
        .update(identityLocations)
        .set({
          identifier,
          path,
          archivedAt: null,
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(identityLocations.id, existing.id))
    }
    return existing.id
  }

  const locationId = createId()
  await tx.insert(identityLocations).values({
    id: locationId,
    organizationId: params.organizationId,
    integrationId: null,
    managedIntegrationId: params.integrationId,
    serviceId: seitonType.serviceId,
    typeId: seitonType.typeId,
    identifier,
    path,
    // 預け先の接続（詳細ページ）へ直接辿れるようにする
    configUrl: `/integrations/${params.integrationId}`,
    setterEmail: params.userEmail ?? null,
    note: MANAGED_LOCATION_NOTE,
  })

  await createAuditLog(
    {
      organizationId: params.organizationId,
      actor: params.actor,
      action: AUDIT_ACTIONS.LOCATION_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: locationId,
      after: {
        identifier,
        serviceId: seitonType.serviceId,
        typeId: seitonType.typeId,
        managedIntegrationId: params.integrationId,
      },
    },
    tx,
  )

  return locationId
}

async function ensureLink(
  tx: Tx,
  params: SyncManagedInventoryParams,
  credentialId: string,
  locationId: string,
): Promise<void> {
  const existing = await tx.query.nhiLinks.findFirst({
    columns: { id: true },
    where: and(eq(nhiLinks.credentialId, credentialId), eq(nhiLinks.locationId, locationId)),
  })
  if (existing) return

  const linkId = createId()
  await tx.insert(nhiLinks).values({ id: linkId, locationId, credentialId })

  // 手動リンク（linkLocationToCredential）と同じ粒度で履歴に残す
  await createAuditLog(
    {
      organizationId: params.organizationId,
      actor: params.actor,
      action: AUDIT_ACTIONS.NHI_LINK_CREATE,
      resourceType: RESOURCE_TYPES.NHI_LINK,
      resourceId: linkId,
      after: { credentialId, locationId },
    },
    tx,
  )
}

/**
 * システムノート（組織に 1 つ）を確保し、管理 Credential をメンバーに加える。
 * タイトルは初期値から変更可能なため、同一性は system_key で判定する。
 */
async function ensureSystemNote(
  tx: Tx,
  params: SyncManagedInventoryParams,
  credentialId: string,
): Promise<string> {
  let note = await tx.query.notes.findFirst({
    where: and(
      eq(notes.organizationId, params.organizationId),
      eq(notes.systemKey, MANAGED_NOTE_SYSTEM_KEY),
    ),
  })

  // 全切断後にアーカイブされたシステムノートは、管理メンバーを再び持たせる前に
  // active へ復元する（アーカイブ済みノートに管理メンバーが入ると「管理メンバーが
  // いる間はアーカイブ不可」の不変条件が壊れた状態で固定されるため）
  if (note && note.status === 'archived') {
    let title = note.title
    for (let n = 2; ; n++) {
      const conflict = await tx.query.notes.findFirst({
        columns: { id: true },
        where: and(
          eq(notes.organizationId, params.organizationId),
          eq(notes.title, title),
          eq(notes.status, 'active'),
        ),
      })
      if (!conflict) break
      title = `${note.title} (${n})`
    }

    const [restored] = await tx
      .update(notes)
      .set({ status: 'active', title, updatedAt: new Date() })
      .where(eq(notes.id, note.id))
      .returning()

    await createAuditLog(
      {
        organizationId: params.organizationId,
        actor: params.actor,
        action: AUDIT_ACTIONS.NOTE_UPDATE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: note.id,
        before: { status: 'archived', title: note.title },
        after: { status: 'active', title },
      },
      tx,
    )

    note = restored!
  }

  if (!note) {
    const noteId = createId()

    // 同名の active な通常ノートがある場合は連番サフィックスで回避する
    let title = MANAGED_NOTE_DEFAULT_TITLE
    for (let n = 2; ; n++) {
      const conflict = await tx.query.notes.findFirst({
        columns: { id: true },
        where: and(
          eq(notes.organizationId, params.organizationId),
          eq(notes.title, title),
          eq(notes.status, 'active'),
        ),
      })
      if (!conflict) break
      title = `${MANAGED_NOTE_DEFAULT_TITLE} (${n})`
    }

    // ノート管理者: 接続したユーザー。system 操作（起動時同期・バックフィル）では
    // 管理者不在を避けるため org admin 全員を設定する
    const adminUserIds = params.userId
      ? [params.userId]
      : (
          await tx.query.users.findMany({
            columns: { id: true },
            where: and(eq(users.organizationId, params.organizationId), eq(users.role, 'admin'), isNull(users.removedAt)),
          })
        ).map((u) => u.id)

    const [created] = await tx
      .insert(notes)
      .values({
        id: noteId,
        organizationId: params.organizationId,
        title,
        description: MANAGED_NOTE_DEFAULT_DESCRIPTION,
        body: MANAGED_NOTE_DEFAULT_BODY,
        category: 'system',
        systemKey: MANAGED_NOTE_SYSTEM_KEY,
        createdBy: params.userId ?? null,
        updatedBy: params.userId ?? null,
      })
      .returning()
    note = created!

    if (adminUserIds.length > 0) {
      await tx.insert(noteAdmins).values(
        adminUserIds.map((userId) => ({ id: createId(), noteId, userId })),
      )
    }

    await createAuditLog(
      {
        organizationId: params.organizationId,
        actor: params.actor,
        action: AUDIT_ACTIONS.NOTE_CREATE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        after: {
          title,
          category: 'system',
          systemKey: MANAGED_NOTE_SYSTEM_KEY,
          adminUserIds,
        },
      },
      tx,
    )
  }

  const membership = await tx.query.noteCredentials.findFirst({
    columns: { id: true },
    where: and(
      eq(noteCredentials.noteId, note.id),
      eq(noteCredentials.credentialId, credentialId),
    ),
  })
  if (!membership) {
    await tx.insert(noteCredentials).values({ id: createId(), noteId: note.id, credentialId })

    // ノート側 + Credential 側の 2 方向に記録する（spec-note.md §11。addNoteCredentials と同じ粒度）
    await createAuditLog(
      {
        organizationId: params.organizationId,
        actor: params.actor,
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: note.id,
        after: { credentialIds: [credentialId] },
      },
      tx,
    )
    await createAuditLog(
      {
        organizationId: params.organizationId,
        actor: params.actor,
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: credentialId,
        after: { noteId: note.id, noteTitle: note.title },
      },
      tx,
    )
  }

  return note.id
}

export type ReleaseManagedInventoryParams = {
  integrationId: string
  organizationId: string
  /**
   * 管理 Credential の扱い:
   * - true: 削除する（切断時の deleteAssociatedData=true）
   * - false: 通常 Credential 化して棚卸し対象に残す（§5.4）
   * - 'phantom-only': identifier_hint が null（預かったキーの実体を指さないレコード）の
   *   場合のみ削除し、実体を指す場合は通常 Credential 化する。キー方式→キーレスの
   *   切り替えで使う: 物理キーは失効していないため棚卸しから消してはならない一方、
   *   キーレス接続で誤登録された実体のないレコードは残しても意味がないため削除する
   */
  deleteCredential: boolean | 'phantom-only'
  actor: NonSlackActor
}

/**
 * 解除（§5.4）: 管理 Location を物理削除し、管理 Credential を通常化（または削除）する。
 *
 * インテグレーション行の削除と同一トランザクションで、integrations 行の削除より
 * 前に呼ぶこと（managed_integration_id の FK 制約のため）。
 */
export async function releaseManagedInventoryInTx(
  tx: Tx,
  params: ReleaseManagedInventoryParams,
): Promise<void> {
  const now = new Date()

  const managedCredential = await tx.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.managedIntegrationId, params.integrationId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })
  const managedLocation = await tx.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.managedIntegrationId, params.integrationId),
      eq(identityLocations.organizationId, params.organizationId),
    ),
  })

  if (!managedCredential && !managedLocation) return

  if (managedLocation) {
    await tx.delete(nhiLinks).where(eq(nhiLinks.locationId, managedLocation.id))
    await tx.delete(locationAdmins).where(eq(locationAdmins.locationId, managedLocation.id))
    await tx.delete(identityLocations).where(eq(identityLocations.id, managedLocation.id))

    await createAuditLog(
      {
        organizationId: params.organizationId,
        actor: params.actor,
        action: AUDIT_ACTIONS.LOCATION_DELETE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: managedLocation.id,
        before: {
          identifier: managedLocation.identifier,
          serviceId: managedLocation.serviceId,
          typeId: managedLocation.typeId,
          managedIntegrationId: params.integrationId,
        },
        after: { archivedAt: now },
      },
      tx,
    )
  }

  const shouldDeleteCredential =
    managedCredential !== undefined &&
    (params.deleteCredential === true ||
      (params.deleteCredential === 'phantom-only' && managedCredential.identifierHint === null))

  if (managedCredential) {
    if (shouldDeleteCredential) {
      await tx
        .delete(credentialAdmins)
        .where(eq(credentialAdmins.credentialId, managedCredential.id))
      await tx
        .delete(noteCredentials)
        .where(eq(noteCredentials.credentialId, managedCredential.id))
      await tx.delete(nhiLinks).where(eq(nhiLinks.credentialId, managedCredential.id))
      await tx.delete(identityCredentials).where(eq(identityCredentials.id, managedCredential.id))
    } else {
      // 通常 Credential 化: 連携先のキーは失効していないため棚卸し対象として残す。
      // enrichment_source は 'integration' のまま残し出自を追跡可能にする
      await tx
        .update(identityCredentials)
        .set({ managedIntegrationId: null, updatedAt: now })
        .where(eq(identityCredentials.id, managedCredential.id))
    }
  }

  await createAuditLog(
    {
      organizationId: params.organizationId,
      actor: params.actor,
      action: AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_RELEASE,
      resourceType: RESOURCE_TYPES.INTEGRATION,
      resourceId: params.integrationId,
      before: {
        credentialId: managedCredential?.id ?? null,
        locationId: managedLocation?.id ?? null,
      },
      after: { credentialDeleted: shouldDeleteCredential },
    },
    tx,
  )
}

/** 単体トランザクションでの解除（認証情報のみ削除する経路用） */
export async function releaseManagedInventory(
  params: ReleaseManagedInventoryParams,
): Promise<void> {
  await db.transaction(async (tx) => releaseManagedInventoryInTx(tx, params))
}
