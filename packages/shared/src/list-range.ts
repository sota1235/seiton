/** 一覧のうち取得する範囲 */
export type ListRange = { limit: number; offset: number }

/**
 * 複数の一覧を順につなげて 1 つの一覧としてページ分割するときに使う。
 * 件数が count の一覧から range の行を取った後、次の一覧から取得する範囲を返す
 */
export function rangeAfter({ limit, offset }: ListRange, count: number): ListRange {
  const taken = Math.min(limit, Math.max(0, count - offset))
  return { limit: limit - taken, offset: Math.max(0, offset - count) }
}
