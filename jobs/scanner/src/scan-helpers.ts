import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, isNull, notInArray, sql, type SQL } from 'drizzle-orm'
// DB 接続は引数（db / トランザクション）で受け取るため、ここではテーブル定義と型のみ import する
import { identityCredentials, identityLocations, integrations } from '@seiton/db'
import type { Actor, db as Db } from '@seiton/db'
import type { LocationArchivedReason, OwnerLabel, ScanSummaryItem } from '@seiton/shared'
import { GENERATED_NAME_KEY, withGeneratedName } from './location-name'

type Tx = Parameters<Parameters<(typeof Db)['transaction']>[0]>[0]

/**
 * 各スキャナの結果のうち index.ts が scan_logs に記録する件数。
 * スキャナ固有の件数（作成した Credential 数など）は交差型で足す
 */
export type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  /** リソース種別ごとの内訳（scan_logs.summary に記録される） */
  summary?: ScanSummaryItem[]
}

/** スキャナが行う操作の監査ログ上の操作者 */
export const SYSTEM_ACTOR = { actorType: 'system', actorId: null } as const satisfies Actor

/**
 * スキャン対象のインテグレーションを取得し、組織と種別を確認する。
 * 見つからない・種別が違う場合はスキャンを始めずに例外にする
 */
export async function loadIntegrationOfType(
  database: Pick<typeof Db, 'query'>,
  params: { integrationId: string; organizationId: string; type: string; label: string },
) {
  const integration = await database.query.integrations.findFirst({
    where: and(
      eq(integrations.id, params.integrationId),
      eq(integrations.organizationId, params.organizationId),
    ),
  })

  if (!integration) {
    throw new Error(`Integration ${params.integrationId} not found`)
  }

  if (integration.type !== params.type) {
    throw new Error(`Integration ${params.integrationId} is not ${params.label} integration`)
  }

  return integration
}

/** ラベル / タグから設置者のメールアドレスを推定する（created_by → owner → creator の順） */
export function extractSetterEmail(tags: Record<string, string> | null | undefined): string | null {
  if (!tags) return null
  return tags['created_by'] ?? tags['owner'] ?? tags['creator'] ?? null
}

/** キーと値の組になったラベルを、照合に使う並びにする */
export function toOwnerLabels(source: Record<string, string>): OwnerLabel[] {
  return Object.entries(source).map(([key, value]) => ({ key, value }))
}

/**
 * 既存の Location の UPDATE で name に入れる値。未設定か、前回付けた名前のままなら新しい名前にし、
 * 人が付けた名前は残す。
 *
 * スキャン中に人が保存した名前を消さないよう、先に読んだ行ではなく更新時の行で判定する
 * （SET の中の raw_metadata は更新前の値を指す）
 */
export function keepHumanName(name: string): SQL {
  return sql`CASE
    WHEN ${identityLocations.name} IS NULL THEN ${name}
    WHEN ${identityLocations.name} = ${identityLocations.rawMetadata}->>'${sql.raw(GENERATED_NAME_KEY)}' THEN ${name}
    ELSE ${identityLocations.name}
  END`
}

/**
 * スキャンで検出した Location を登録する。既存（同じインテグレーション・タイプ・識別子）なら
 * 最終検出日時と付帯情報を更新し、アーカイブ済みなら復活させる。
 *
 * `setterEmail` は渡したときだけ書き込む（null を渡すと null で上書きする）。
 * 設置者を取得できないスキャナは省略し、既存の値に触れない
 */
export async function upsertScannedLocation(
  tx: Tx,
  params: {
    organizationId: string
    integrationId: string
    type: { serviceId: string; typeId: string }
    identifier: string
    /** buildLocationName の値。人が付けた名前があれば使わない */
    name: string
    path: string
    configUrl: string | null
    rawMetadata: Record<string, unknown>
    setterEmail?: string | null
  },
): Promise<'created' | 'updated'> {
  const setter = params.setterEmail !== undefined ? { setterEmail: params.setterEmail } : {}

  const existing = await tx.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.integrationId, params.integrationId),
      eq(identityLocations.typeId, params.type.typeId),
      eq(identityLocations.identifier, params.identifier),
    ),
  })

  const rawMetadata = withGeneratedName(params.rawMetadata, params.name)

  if (!existing) {
    await tx.insert(identityLocations).values({
      id: createId(),
      organizationId: params.organizationId,
      integrationId: params.integrationId,
      serviceId: params.type.serviceId,
      typeId: params.type.typeId,
      identifier: params.identifier,
      path: params.path,
      configUrl: params.configUrl,
      name: params.name,
      rawMetadata,
      ...setter,
      firstDetectedAt: new Date(),
      lastSeenAt: new Date(),
    })
    return 'created'
  }

  await tx
    .update(identityLocations)
    .set({
      lastSeenAt: new Date(),
      configUrl: params.configUrl,
      name: keepHumanName(params.name),
      rawMetadata,
      ...setter,
      archivedAt: null,
      archivedReason: null,
      updatedAt: new Date(),
    })
    .where(eq(identityLocations.id, existing.id))
  return 'updated'
}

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
    set(values: { archivedAt: Date; archivedReason: LocationArchivedReason | null; updatedAt: Date }): {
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
 * - `archivedReason` は、通常の消失と案内を分けたいときだけ渡す。対象は `onlyCondition` で絞る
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
    onlyCondition?: SQL
    archivedReason?: LocationArchivedReason
  },
): Promise<number> {
  const conditions: (SQL | undefined)[] = [
    eq(identityLocations.integrationId, params.integrationId),
    isNull(identityLocations.archivedAt),
    ...(params.excludeConditions ?? []),
    params.onlyCondition,
  ]
  if (params.seenIdentifiers.length > 0) {
    conditions.push(notInArray(identityLocations.identifier, params.seenIdentifiers))
  }

  const deleted = await tx
    .update(identityLocations)
    .set({ archivedAt: new Date(), archivedReason: params.archivedReason ?? null, updatedAt: new Date() })
    .where(and(...conditions))
    .returning()
  return deleted.length
}

/**
 * アーカイブの理由を取り消す。API が再び有効になり一覧を取得できたのに見つからなかった Location は、
 * 「API が無効」ではなく「削除された」ものなので、通常のアーカイブに戻す。
 * 見つかった Location の理由は upsertScannedLocation が消すため、upsert の後に呼ぶこと
 */
export async function clearLocationArchivedReason(
  tx: Pick<Tx, 'update'>,
  params: { integrationId: string; reason: LocationArchivedReason; excludeConditions: SQL[] },
): Promise<void> {
  await tx
    .update(identityLocations)
    .set({ archivedReason: null, updatedAt: new Date() })
    .where(and(
      eq(identityLocations.integrationId, params.integrationId),
      eq(identityLocations.archivedReason, params.reason),
      ...params.excludeConditions,
    ))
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

/** 発行元の有効期限が、保存済みの値から変わったか（延長・短縮・期限の撤廃を反映するため） */
export function issuerExpiryChanged(stored: Date | null | undefined, fetched: Date | null): boolean {
  return (stored?.getTime() ?? null) !== (fetched?.getTime() ?? null)
}

/** syncCredentialPresence が必要とする最小限のトランザクション形状 */
type PresenceSyncTx = {
  update(table: typeof identityCredentials): {
    set(values: Record<string, unknown>): {
      where(condition: SQL | undefined): PromiseLike<unknown>
    }
  }
}

/**
 * キー順に依存しない JSON 文字列化（jsonb は保存時にキー順を正規化するため、
 * 読み戻した値と組み立てた値を JSON.stringify で比べると値が同じでも差分になる）
 */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

/**
 * スキャナが permissions.details に記録した内容が今回の取得結果と異なるか（全スキャナ共通）。
 * jsonb から読み戻した既存値はキー順が保存時に並び替えられているため、順序に依存せず比較する
 */
export function scannedDetailsChanged(existingPermissions: unknown, nextDetails: unknown): boolean {
  const existingDetails = (existingPermissions as { details?: unknown } | null | undefined)?.details
  return stableStringify(existingDetails) !== stableStringify(nextDetails)
}

export type SyncCredentialPresenceParams = {
  organizationId: string
  integrationId: string
  /** 同期対象のキータイプ（このインテグレーションが列挙する種別） */
  keyTypeId: string
  /** 今回のスキャンで発行元の一覧に居た Credential の id */
  seenCredentialIds: string[]
  /**
   * 発行元が状態を返す連携（§6.1「状態が取れる」クラス）のみ指定する。
   * 指定した行は存在の同期に加えて issuer_status も発行元の値で上書きする。
   * 未指定の行（「存在が取れる」クラス）の issuer_status には触れない。
   * issuer_credential_id は突合キーであり、作成・引き取り時にスキャナが書く（ここでは触れない）
   */
  issuerStatusById?: Map<string, string | null>
  /**
   * この種別の取得が完全だったか。false（部分失敗あり）の場合は「居なかった」判定を
   * 行わない — 見えなかっただけの可能性があり、消失を誤記録すると §7 のガードが
   * 外れて生きたキーをアーカイブできてしまうため（spec-inventory-lifecycle.md §6.2）
   */
  complete: boolean
  /**
   * 一覧を複数の単位（Google Cloud のプロジェクトなど）に分けて取得する場合に渡す。
   * 失敗した単位の Credential だけを消失判定から外し、残りは通常どおり判定する
   */
  scopes?: {
    /** 検出できた Credential の id → 単位 */
    byCredentialId: Map<string, string>
    /** 一覧を完全には取得できなかった単位 */
    failed: string[]
  }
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
 * - issuerStatusById を渡された行: 上記に加えて issuer_status を発行元の値で上書き
 *   （「状態が取れる」クラス。発行元の状態の書き込み経路をこのヘルパーに一本化する）
 *
 * status（台帳）/ issuer_credential_id / ユーザー編集項目には一切触れない。issuer_status も
 * issuerStatusById が無い行には触れない。archived の行も同期する（アーカイブ後に発行元へ
 * 残っている検知に使う）。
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
    const presenceValues = {
      sourceIntegrationId: sql`CASE
        WHEN ${identityCredentials.managedIntegrationId} IS NOT NULL THEN ${identityCredentials.sourceIntegrationId}
        WHEN ${identityCredentials.sourceIntegrationId} IS NULL THEN ${params.integrationId}
        WHEN ${identityCredentials.sourceIntegrationId} IN ${disconnectedIntegrationIds} THEN ${params.integrationId}
        ELSE ${identityCredentials.sourceIntegrationId}
      END`,
      issuerMissingSince: null,
      issuerSyncedAt: now,
      updatedAt: now,
    }

    // 発行元の状態は取り得る値が少数（active / inactive / archived 等）なので、状態ごとに
    // まとめて更新する（行ごとの UPDATE にしない）。状態を持たない行はひとまとめに更新する
    const statusById = params.issuerStatusById ?? new Map<string, string | null>()
    const idsByStatus = new Map<string | null, string[]>()
    const withoutStatus: string[] = []
    for (const id of seen) {
      if (statusById.has(id)) {
        const status = statusById.get(id) ?? null
        idsByStatus.set(status, [...(idsByStatus.get(status) ?? []), id])
      } else {
        withoutStatus.push(id)
      }
    }

    for (const [issuerStatus, ids] of idsByStatus) {
      await tx
        .update(identityCredentials)
        .set({ ...presenceValues, issuerStatus })
        .where(inArray(identityCredentials.id, ids))
    }
    if (withoutStatus.length > 0) {
      await tx
        .update(identityCredentials)
        .set(presenceValues)
        .where(inArray(identityCredentials.id, withoutStatus))
    }
  }

  const idsByScope = new Map<string, string[]>()
  for (const [id, scope] of params.scopes?.byCredentialId ?? []) {
    idsByScope.set(scope, [...(idsByScope.get(scope) ?? []), id])
  }
  for (const [scope, ids] of idsByScope) {
    await tx
      .update(identityCredentials)
      .set({ issuerScope: scope })
      .where(and(
        inArray(identityCredentials.id, ids),
        sql`${identityCredentials.issuerScope} IS DISTINCT FROM ${scope}`,
      ))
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
  if (params.scopes && params.scopes.failed.length > 0) {
    // 単位が未記録（NULL）の行は NOT IN の結果が NULL になり、判定から外れる。
    // 失敗した単位のものかもしれないため、この挙動でよい
    missingConditions.push(notInArray(identityCredentials.issuerScope, params.scopes.failed))
  }

  await tx
    .update(identityCredentials)
    .set({ issuerMissingSince: now, issuerSyncedAt: now, updatedAt: now })
    .where(and(...missingConditions))
}
