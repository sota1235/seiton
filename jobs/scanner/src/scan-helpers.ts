import { and, eq, inArray, isNull, notInArray, sql, type SQL } from 'drizzle-orm'
// DB 接続はトランザクション経由で受け取るため、ここではテーブル定義のみ import する
import { identityCredentials, identityLocations, integrations } from '@seiton/db'

/**
 * LIKE / NOT LIKE パターンに埋め込む値のメタ文字（\ % _）をエスケープする。
 *
 * soft-delete の除外パターンにスクリプト名等を生のまま埋め込むと、`_` が
 * 任意 1 文字のワイルドカードとして解釈され、名前が近い別リソースの location
 * まで誤って除外（= 削除漏れ）し得る。PostgreSQL の LIKE のデフォルトの
 * エスケープ文字はバックスラッシュ。
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}

/** softDeleteMissingLocations が必要とする最小限のトランザクション形状 */
type SoftDeleteTx = {
  update(table: typeof identityLocations): {
    set(values: { archivedAt: Date; updatedAt: Date }): {
      where(condition: SQL | undefined): { returning(): Promise<unknown[]> }
    }
  }
}

/**
 * 今回のスキャンで検出されなかった location を soft-delete する（全スキャナ共通）。
 *
 * - `seenIdentifiers` が空の場合は「全件検出されなかった」として扱う
 *   （notInArray に空配列を渡せないため条件自体を省く）
 * - `excludeConditions` には「取得に失敗したため見えなかっただけ」のリソースを
 *   除外する条件（notLike 等）を渡す。パターンに埋め込む値は必ず
 *   escapeLikePattern でエスケープすること
 *
 * この処理はスキャン失敗を「0 件」と誤認するとインベントリを全削除してしまう、
 * プロダクトで最も破壊的な箇所のため、各スキャナで個別に実装せずここに集約する。
 */
export async function softDeleteMissingLocations(
  tx: SoftDeleteTx,
  params: {
    integrationId: string
    seenIdentifiers: string[]
    excludeConditions?: SQL[]
  },
): Promise<number> {
  const conditions: (SQL | undefined)[] = [
    eq(identityLocations.integrationId, params.integrationId),
    isNull(identityLocations.archivedAt),
    ...(params.excludeConditions ?? []),
  ]
  if (params.seenIdentifiers.length > 0) {
    conditions.push(notInArray(identityLocations.identifier, params.seenIdentifiers))
  }

  const deleted = await tx
    .update(identityLocations)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(and(...conditions))
    .returning()
  return deleted.length
}

/**
 * Credential の最終使用日時を書き換えるべきか（全スキャナ共通）。
 *
 * 取得に失敗した場合（fetched が null）に既存の値を消さないこと、および
 * 一時的に古い値を読んでも巻き戻さないことを保証する。実際の最終使用日時は
 * 前に進むだけなので、前進する場合のみ更新する。
 */
export function shouldUpdateLastUsedAt(stored: Date | null, fetched: Date | null): boolean {
  if (!fetched) return false
  if (!stored) return true
  return fetched.getTime() > stored.getTime()
}

/** syncCredentialPresence が必要とする最小限のトランザクション形状 */
type PresenceSyncTx = {
  update(table: typeof identityCredentials): {
    set(values: Record<string, unknown>): {
      where(condition: SQL | undefined): PromiseLike<unknown>
    }
  }
}

export type SyncCredentialPresenceParams = {
  organizationId: string
  integrationId: string
  /** 同期対象のキータイプ（このインテグレーションが列挙する種別） */
  keyTypeId: string
  /** 今回のスキャンで発行元の一覧に居た Credential の id */
  seenCredentialIds: string[]
  /**
   * この種別の取得が完全だったか。false（部分失敗あり）の場合は「居なかった」判定を
   * 行わない — 見えなかっただけの可能性があり、消失を誤記録すると §7 のガードが
   * 外れて生きたキーをアーカイブできてしまうため（spec-inventory-lifecycle.md §6.2）
   */
  complete: boolean
  now?: Date
}

/**
 * 自動検出した Credential の「発行元に存在するか」を同期する（全スキャナ共通。
 * spec-inventory-lifecycle.md §6.1 の「存在の同期」）。
 *
 * - 居た行: source_integration_id を付与（未設定、または同期元が切断済みの場合。接続中の
 *   他インテグレーションが同期中の行と管理行は奪わない）、issuer_synced_at 更新、
 *   issuer_missing_since クリア
 * - 居なかった行（このインテグレーションが同期している同種別の行のうち今回見えなかったもの）:
 *   issuer_missing_since を初回のみセット
 *
 * status / issuer_status / ユーザー編集項目には一切触れない。archived の行も同期する
 * （アーカイブ後に発行元へ残っている検知に使う）。
 */
export async function syncCredentialPresence(
  tx: PresenceSyncTx,
  params: SyncCredentialPresenceParams,
): Promise<void> {
  const now = params.now ?? new Date()
  const seen = [...new Set(params.seenCredentialIds)]

  if (seen.length > 0) {
    // 同期元の引き取りルール:
    // - セルフインベントリの管理行（managed_integration_id あり）は所有者が固定なので付けない
    //   （別インテグレーションが同じアカウントを列挙しても奪わない）
    // - 未設定なら付与する
    // - 切断済みインテグレーションが同期元のままなら引き取る（切断→再接続で新しい行になるため）
    // - それ以外（接続中の別インテグレーションが同期中）は奪わない
    const disconnectedIntegrationIds = sql`(SELECT ${integrations.id} FROM ${integrations} WHERE ${integrations.status} = 'disconnected')`
    await tx
      .update(identityCredentials)
      .set({
        sourceIntegrationId: sql`CASE
          WHEN ${identityCredentials.managedIntegrationId} IS NOT NULL THEN ${identityCredentials.sourceIntegrationId}
          WHEN ${identityCredentials.sourceIntegrationId} IS NULL THEN ${params.integrationId}
          WHEN ${identityCredentials.sourceIntegrationId} IN ${disconnectedIntegrationIds} THEN ${params.integrationId}
          ELSE ${identityCredentials.sourceIntegrationId}
        END`,
        issuerMissingSince: null,
        issuerSyncedAt: now,
        updatedAt: now,
      })
      .where(inArray(identityCredentials.id, seen))
  }

  if (!params.complete) return

  const missingConditions: (SQL | undefined)[] = [
    eq(identityCredentials.organizationId, params.organizationId),
    eq(identityCredentials.sourceIntegrationId, params.integrationId),
    eq(identityCredentials.keyTypeId, params.keyTypeId),
    isNull(identityCredentials.issuerMissingSince),
  ]
  if (seen.length > 0) {
    missingConditions.push(notInArray(identityCredentials.id, seen))
  }

  await tx
    .update(identityCredentials)
    .set({ issuerMissingSince: now, issuerSyncedAt: now, updatedAt: now })
    .where(and(...missingConditions))
}
