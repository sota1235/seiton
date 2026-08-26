import { and, eq } from 'drizzle-orm'
import { db } from '../index'
import { integrations } from '../schema/integrations'
import { identityLocations } from '../schema/identity-locations'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { buildManagedLocationIdentifier } from './managed-inventory-service'

/**
 * インテグレーション（接続設定）のサービス層。
 *
 * 重要: credential の値（秘密鍵・SA キー JSON 等）はこのレイヤに渡さないこと。
 * 暗号化された本体は credentials DB にのみ存在し、監査ログにも保存しない。
 */
export class IntegrationServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND',
  ) {
    super(message)
    this.name = 'IntegrationServiceError'
  }
}

type ActorParams = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

async function findOwnedIntegration(integrationId: string, organizationId: string) {
  const existing = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, integrationId),
      eq(integrations.organizationId, organizationId),
    ),
  })
  if (!existing) {
    throw new IntegrationServiceError('インテグレーションが見つかりません', 'NOT_FOUND')
  }
  return existing
}

export type UpdateIntegrationConfigParams = {
  integrationId: string
  organizationId: string
  /** 非秘密の接続設定のみ。credential の値は絶対に渡さないこと */
  config: Record<string, unknown>
} & ActorParams

/**
 * インテグレーションの接続設定（config）を更新する。
 *
 * config は一覧 API から組織のメンバー全員に返るため、呼び出し元で
 * 許可リストによる検証を済ませてから渡すこと（秘密情報を載せない）。
 * 内容に変化がない場合は更新も監査ログの記録も行わない。
 */
export async function updateIntegrationConfig(params: UpdateIntegrationConfigParams) {
  const { integrationId, organizationId, config, actorType, actorId } = params

  const existing = await findOwnedIntegration(integrationId, organizationId)
  const before = (existing.config ?? {}) as Record<string, unknown>
  const after = { ...before, ...config }

  if (JSON.stringify(before) === JSON.stringify(after)) {
    return existing
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(integrations)
      .set({ config: after, updatedAt: new Date() })
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, organizationId),
        ),
      )
      .returning()

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: { config: before },
        after: { config: after },
      },
      tx,
    )

    return updated!
  })
}

export type RenameIntegrationParams = {
  integrationId: string
  organizationId: string
  displayName: string
} & ActorParams

/**
 * インテグレーションの表示名を変更する。
 * 名前が変わらない場合は更新も監査ログの記録も行わない。
 */
export async function renameIntegration(params: RenameIntegrationParams) {
  const { integrationId, organizationId, displayName, actorType, actorId } = params

  const existing = await findOwnedIntegration(integrationId, organizationId)

  if (existing.displayName === displayName) {
    return existing
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(integrations)
      .set({ displayName, updatedAt: new Date() })
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, organizationId),
        ),
      )
      .returning()

    // 管理 Location（セルフインベントリ）の識別子は表示名を映しているため追随させる
    await tx
      .update(identityLocations)
      .set({
        identifier: buildManagedLocationIdentifier(displayName),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(identityLocations.managedIntegrationId, integrationId),
          eq(identityLocations.organizationId, organizationId),
        ),
      )

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.INTEGRATION_RENAME,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: { displayName: existing.displayName },
        after: { displayName },
      },
      tx,
    )

    return updated!
  })
}

export type RecordIntegrationCredentialUpdateParams = {
  integrationId: string
  organizationId: string
  /**
   * credential から抽出した非秘密の表示用情報のみ。
   * `extractPublicIntegrationConfig()` の戻り値を渡すこと（許可リストで絞られている）。
   */
  publicConfig: Record<string, unknown>
} & ActorParams

/**
 * credential 上書き後の後処理。
 * 表示用 config を新しい認証情報の内容へ更新し、監査ログを記録する。
 *
 * 監査ログには「どのインテグレーションの認証情報が差し替えられたか」と
 * 非秘密の表示用情報のみを残す。credential の値そのものは記録しない。
 */
export async function recordIntegrationCredentialUpdate(
  params: RecordIntegrationCredentialUpdateParams,
) {
  const { integrationId, organizationId, publicConfig, actorType, actorId } = params

  const existing = await findOwnedIntegration(integrationId, organizationId)
  const currentConfig = (existing.config ?? {}) as Record<string, unknown>
  const nextConfig = { ...currentConfig, ...publicConfig }

  const changedKeys = Object.keys(publicConfig).filter(
    (key) => currentConfig[key] !== publicConfig[key],
  )

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(integrations)
      .set({ config: nextConfig, updatedAt: new Date() })
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, organizationId),
        ),
      )
      .returning()

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_UPDATE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: pick(currentConfig, changedKeys),
        after: pick(publicConfig, changedKeys),
      },
      tx,
    )

    return updated!
  })
}

export type RecordIntegrationCredentialDeletionParams = {
  integrationId: string
  organizationId: string
} & ActorParams

/**
 * credential 削除の監査ログを記録する。
 * 表示用 config は「以前どの認証情報が設定されていたか」を追えるよう残す。
 */
export async function recordIntegrationCredentialDeletion(
  params: RecordIntegrationCredentialDeletionParams,
) {
  const { integrationId, organizationId, actorType, actorId } = params

  const existing = await findOwnedIntegration(integrationId, organizationId)

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_DELETE,
    resourceType: RESOURCE_TYPES.INTEGRATION,
    resourceId: integrationId,
    before: { integrationType: existing.type },
  })
}

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of keys) {
    result[key] = source[key] ?? null
  }
  return result
}
