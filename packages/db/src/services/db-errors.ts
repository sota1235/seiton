/**
 * PostgreSQL の unique 制約違反 (23505) かどうかを判定する。
 * check-then-insert の同時実行競合を冪等に処理するために使う
 */
export function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  if ((err as { code?: unknown }).code === '23505') return true
  const cause = (err as { cause?: unknown }).cause
  return (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: unknown }).code === '23505'
  )
}
