/**
 * DB 接続プールの共通設定。
 *
 * postgres.js はオプション未指定だとプール上限 10・`idle_timeout` なし
 * （アイドル接続を閉じない）で動く。Cloud Run では web / scanner / migration の
 * 各インスタンスがそれぞれプールを持つため、負荷で一度膨らんだプールが
 * アイドルのまま残り続け、staging の Cloud SQL の max_connections を食い潰して
 * マイグレーションジョブが接続できなくなる障害が実際に起きた
 * （FATAL 53300: remaining connection slots are reserved）。
 *
 * ここで上限を絞り、アイドル接続を一定時間で返すことで、インスタンス数 ×
 * プール上限が接続枠を超えないようにする。上限は環境変数で上書きできる。
 */

/** アイドル接続を閉じるまでの秒数。バースト後に接続を返し、枠を占有し続けない */
export const DATABASE_POOL_IDLE_TIMEOUT_SECONDS = 30

/** 接続の最大寿命（秒）。Cloud SQL 側のメンテナンス等で残った古い接続を入れ替える */
export const DATABASE_POOL_MAX_LIFETIME_SECONDS = 60 * 60

/** 主 DB（DATABASE_URL）のプール上限の既定値 */
export const DATABASE_POOL_MAX_DEFAULT = 5

/** credentials DB のプール上限の既定値。呼び出し頻度が低いため主 DB より小さい */
export const CREDENTIALS_DB_POOL_MAX_DEFAULT = 3

/**
 * 環境変数からプール上限を解決する。未設定・不正値（非整数・0 以下）は
 * フォールバックに落とし、設定ミスで接続不能・無制限にならないようにする
 */
export function resolvePoolMax(envValue: string | undefined, fallback: number): number {
  if (envValue === undefined || envValue.trim() === '') return fallback
  const parsed = Number(envValue)
  if (!Number.isInteger(parsed) || parsed < 1) return fallback
  return parsed
}

/**
 * postgres.js に渡すプール関連オプションを組み立てる。
 * `@seiton/db`（DATABASE_POOL_MAX）と `@seiton/credentials-db`
 * （CREDENTIALS_DB_POOL_MAX）の両方から使う
 */
export function buildPostgresPoolOptions(
  envValue: string | undefined,
  fallbackMax: number,
): { max: number; idle_timeout: number; max_lifetime: number } {
  return {
    max: resolvePoolMax(envValue, fallbackMax),
    idle_timeout: DATABASE_POOL_IDLE_TIMEOUT_SECONDS,
    max_lifetime: DATABASE_POOL_MAX_LIFETIME_SECONDS,
  }
}
