import { and, eq, isNull, notInArray, type SQL } from 'drizzle-orm'
// DB 接続はトランザクション経由で受け取るため、ここではテーブル定義のみ import する
import { identityLocations } from '@seiton/db'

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
