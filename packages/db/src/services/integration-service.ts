import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, isNotNull, notInArray } from 'drizzle-orm'
import { ISSUE_INTEGRATION_TYPE } from '@seiton/shared'
import { db } from '../index'
import { credentialAdmins } from '../schema/credential-admins'
import { integrations } from '../schema/integrations'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { locationAdmins } from '../schema/location-admins'
import { nhiLinks } from '../schema/nhi-links'
import { noteCredentials } from '../schema/note-credentials'
import { scanLogs } from '../schema/scan-logs'
import { createAuditLog } from '../audit-log-helper'
import type { Actor, NonSlackActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { endIssueLinksForIntegrationInTx } from './issue-link-service'
import { buildManagedLocationIdentifier, releaseManagedInventoryInTx } from './managed-inventory-service'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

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

export type CreateIntegrationParams = {
  organizationId: string
  type: string
  displayName: string
  /** 非秘密の接続設定のみ。credential の値は絶対に渡さないこと */
  config: Record<string, unknown>
  actor: Actor
}

/**
 * 接続を作成する。config は一覧 API から組織のメンバー全員に返るため、
 * 呼び出し元で許可リストによる検証を済ませてから渡すこと。
 *
 * 種別ごとに 1 つに限る接続（Issue 用）が既にあれば、DB の一意制約違反がそのまま投げられる
 */
export async function createIntegration(params: CreateIntegrationParams) {
  const { organizationId, type, displayName, config, actor } = params
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(integrations)
      .values({ id: createId(), organizationId, type, displayName, config, status: 'active' })
      .returning()
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.INTEGRATION_CREATE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: created!.id,
        after: { type, displayName, config },
      },
      tx,
    )
    return created!
  })
}

/**
 * 作成した直後の接続を取り消す。認証情報は別の DB にあり、作成と同じトランザクションにできないため、
 * 認証情報を保存できなかったときに呼ぶ。使い始めた接続の削除には disconnectIntegration を使うこと
 */
export async function discardCreatedIntegration(params: {
  integrationId: string
  organizationId: string
  actor: Actor
}): Promise<void> {
  const { integrationId, organizationId, actor } = params
  await db.transaction(async (tx) => {
    const [discarded] = await tx
      .delete(integrations)
      .where(and(eq(integrations.id, integrationId), eq(integrations.organizationId, organizationId)))
      .returning()
    if (!discarded) return
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.INTEGRATION_CREATE_CANCEL,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: { type: discarded.type, displayName: discarded.displayName },
      },
      tx,
    )
  })
}

export type DisconnectIntegrationParams = {
  integrationId: string
  organizationId: string
  /**
   * false: 行を disconnected にして残し、検出データとスキャン履歴も保持する。
   * true: 行・スキャン履歴・スキャンで検出したデータを削除する
   */
  deleteAssociatedData: boolean
  /**
   * 預かっている認証情報を credentials DB から削除する。失敗したら切断も取り消すため、確定の直前に呼ぶ。
   * 切断した後に削除だけが失敗すると、画面から消せない鍵が残る
   */
  deleteCredential: () => Promise<void>
  actor: NonSlackActor
}

/**
 * 接続を切断する（spec-inventory-lifecycle.md §8）。切断した（または削除した）行を返す。
 *
 * 進行中のスキャンがないことは、呼び出し元で先に確かめる。書き込み中に接続を消すと、
 * FK エラーや検出データの追加が起きる
 */
export async function disconnectIntegration(params: DisconnectIntegrationParams) {
  const { integrationId, organizationId, deleteAssociatedData, deleteCredential, actor } = params
  const ownedIntegration = and(
    eq(integrations.id, integrationId),
    eq(integrations.organizationId, organizationId),
  )

  return db.transaction(async (tx) => {
    // 以降は関連テーブルを接続の ID で削除・更新するため、先に自組織の接続か確かめる。
    // 同時に切断されたとき、後の方が切断前の状態を見て履歴を重ねないよう、行をロックする
    const [existing] = await tx.select().from(integrations).where(ownedIntegration).for('update')
    if (!existing) {
      throw new IntegrationServiceError('インテグレーションが見つかりません', 'NOT_FOUND')
    }
    const recordDisconnect = (after: Record<string, unknown>) =>
      createAuditLog(
        {
          organizationId,
          actor,
          action: AUDIT_ACTIONS.INTEGRATION_DISCONNECT,
          resourceType: RESOURCE_TYPES.INTEGRATION,
          resourceId: integrationId,
          // 関連データも削除すると行が残らないため、何の接続だったかをここに残す
          before: {
            type: existing.type,
            displayName: existing.displayName,
            status: existing.status,
            config: existing.config,
          },
          after: { deleteAssociatedData, ...after },
        },
        tx,
      )

    // 管理レコードを先に解除する（managed_integration_id の FK があり、integrations 行より後には消せない。
    // spec-integration-credential-self-management.md §5.4）
    await releaseManagedInventoryInTx(tx, {
      integrationId,
      organizationId,
      deleteCredential: deleteAssociatedData,
      actor,
    })

    if (deleteAssociatedData) {
      const deletedCounts = await deleteScannedDataInTx(tx, { integrationId, organizationId })
      const [row] = await tx.delete(integrations).where(ownedIntegration).returning()
      await recordDisconnect(deletedCounts)
      await deleteCredential()
      return row!
    }

    // Location・リンク・管理者・Credential の同期元は変更しない。要対応「切断済み連携由来」として
    // 表示し、掃除やアーカイブの判断は利用者に委ねる
    const [row] = await tx
      .update(integrations)
      .set({ status: 'disconnected', updatedAt: new Date() })
      .where(ownedIntegration)
      .returning()
    // GitHub の Issue はそのまま残る。つなぎ直しても引き継がない（spec-issue-tracker.md §3）。
    // 先に紐付けを終えると、その間に作られた紐付けが残るため、disconnected にした後に行う
    if (row!.type === ISSUE_INTEGRATION_TYPE) {
      await endIssueLinksForIntegrationInTx(tx, { organizationId, integrationId, actor })
    }
    // 切断済みの接続をもう一度切断しても、変わるものがないため残さない
    if (existing.status !== 'disconnected') await recordDisconnect({ status: 'disconnected' })
    await deleteCredential()
    return row!
  })
}

/** 接続のスキャンが検出したデータとスキャン履歴を消し、integrations 行を削除できる状態にする */
async function deleteScannedDataInTx(
  tx: Tx,
  { integrationId, organizationId }: { integrationId: string; organizationId: string },
): Promise<{ deletedCredentials: number; deletedLocations: number }> {
  const locations = await tx
    .select({ id: identityLocations.id })
    .from(identityLocations)
    .where(and(
      eq(identityLocations.integrationId, integrationId),
      eq(identityLocations.organizationId, organizationId),
    ))
  const locationIds = locations.map(({ id }) => id)
  const credentialIds = await findDeletableCredentialIds(tx, { integrationId, organizationId, locationIds })

  // FK があるため、参照している側から消す
  if (credentialIds.length > 0) {
    await tx.delete(credentialAdmins).where(inArray(credentialAdmins.credentialId, credentialIds))
    await tx.delete(noteCredentials).where(inArray(noteCredentials.credentialId, credentialIds))
    await tx.delete(nhiLinks).where(inArray(nhiLinks.credentialId, credentialIds))
  }
  if (locationIds.length > 0) {
    await tx.delete(locationAdmins).where(inArray(locationAdmins.locationId, locationIds))
    await tx.delete(nhiLinks).where(inArray(nhiLinks.locationId, locationIds))
  }
  if (credentialIds.length > 0) {
    await tx.delete(identityCredentials).where(and(
      inArray(identityCredentials.id, credentialIds),
      eq(identityCredentials.organizationId, organizationId),
    ))
  }
  await tx.delete(identityLocations).where(and(
    eq(identityLocations.integrationId, integrationId),
    eq(identityLocations.organizationId, organizationId),
  ))

  // 残した Credential は、発行元同期の対象外（手動管理と同じ扱い）に戻す。
  // source_integration_id の FK が残ると integrations 行を削除できない
  await tx
    .update(identityCredentials)
    .set({ sourceIntegrationId: null, updatedAt: new Date() })
    .where(and(
      eq(identityCredentials.sourceIntegrationId, integrationId),
      eq(identityCredentials.organizationId, organizationId),
    ))

  await tx.delete(scanLogs).where(and(
    eq(scanLogs.integrationId, integrationId),
    eq(scanLogs.organizationId, organizationId),
  ))
  return { deletedCredentials: credentialIds.length, deletedLocations: locationIds.length }
}

/**
 * 接続と一緒に削除してよい Credential の ID を返す。
 *
 * 候補は、接続の Location にリンクされたものと、接続が発行元を同期しているもの
 * （IAM アクセスキー等は Location を持たず、リンクからは拾えない）。
 * そのうち「この接続のスキャンが検出したもの」だけを返し、次のものは残す
 * - スキャナ以外が登録したもの。1Password のようにスキャンが Credential を作らない連携では、
 *   リンクされた Credential はすべて手動登録で、残さないと全て消える
 * - 他の接続の管理 Credential（自分の分は releaseManagedInventoryInTx が処理済み）
 * - この接続以外の Location にもリンクされているもの。他所にも設置されている事実ごと消える
 */
async function findDeletableCredentialIds(
  tx: Tx,
  params: { integrationId: string; organizationId: string; locationIds: string[] },
): Promise<string[]> {
  const { integrationId, organizationId, locationIds } = params
  const [linked, sourced] = await Promise.all([
    locationIds.length > 0
      ? tx.select({ id: nhiLinks.credentialId }).from(nhiLinks).where(inArray(nhiLinks.locationId, locationIds))
      : [],
    tx
      .select({ id: identityCredentials.id })
      .from(identityCredentials)
      .where(and(
        eq(identityCredentials.sourceIntegrationId, integrationId),
        eq(identityCredentials.organizationId, organizationId),
      )),
  ])
  const candidateIds = [...new Set([...linked, ...sourced].map(({ id }) => id))]
  if (candidateIds.length === 0) return []

  const [scannerCreated, managed, linkedElsewhere] = await Promise.all([
    tx
      .select({ id: identityCredentials.id })
      .from(identityCredentials)
      .where(and(
        inArray(identityCredentials.id, candidateIds),
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.enrichmentSource, 'scanner'),
      )),
    tx
      .select({ id: identityCredentials.id })
      .from(identityCredentials)
      .where(and(
        inArray(identityCredentials.id, candidateIds),
        eq(identityCredentials.organizationId, organizationId),
        isNotNull(identityCredentials.managedIntegrationId),
      )),
    tx
      .select({ id: nhiLinks.credentialId })
      .from(nhiLinks)
      .where(and(
        inArray(nhiLinks.credentialId, candidateIds),
        ...(locationIds.length > 0 ? [notInArray(nhiLinks.locationId, locationIds)] : []),
      )),
  ])
  const kept = new Set([...managed, ...linkedElsewhere].map(({ id }) => id))
  return scannerCreated.map(({ id }) => id).filter((id) => !kept.has(id))
}

export type UpdateIntegrationConfigParams = {
  integrationId: string
  organizationId: string
  /** 非秘密の接続設定のみ。credential の値は絶対に渡さないこと */
  config: Record<string, unknown>
  actor: Actor
}

/**
 * インテグレーションの接続設定（config）を更新する。
 *
 * config は一覧 API から組織のメンバー全員に返るため、呼び出し元で
 * 許可リストによる検証を済ませてから渡すこと（秘密情報を載せない）。
 * 内容に変化がない場合は更新も監査ログの記録も行わない。
 */
export async function updateIntegrationConfig(params: UpdateIntegrationConfigParams) {
  const { integrationId, organizationId, config, actor } = params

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
        actor,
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
  actor: Actor
}

/**
 * インテグレーションの表示名を変更する。
 * 名前が変わらない場合は更新も監査ログの記録も行わない。
 */
export async function renameIntegration(params: RenameIntegrationParams) {
  const { integrationId, organizationId, displayName, actor } = params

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
        actor,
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
  actor: Actor
}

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
  const { integrationId, organizationId, publicConfig, actor } = params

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
        actor,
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
  actor: Actor
}

/**
 * credential 削除の監査ログを記録する。
 * 表示用 config は「以前どの認証情報が設定されていたか」を追えるよう残す。
 */
export async function recordIntegrationCredentialDeletion(
  params: RecordIntegrationCredentialDeletionParams,
) {
  const { integrationId, organizationId, actor } = params

  const existing = await findOwnedIntegration(integrationId, organizationId)

  // 認証情報は別の DB にあり、削除と同じトランザクションにはできない
  await db.transaction((tx) =>
    createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_DELETE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: { integrationType: existing.type },
      },
      tx,
    ),
  )
}

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of keys) {
    result[key] = source[key] ?? null
  }
  return result
}
