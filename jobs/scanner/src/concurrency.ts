/**
 * 同時実行数を制限して非同期処理をマップする。
 *
 * Promise.all に配列をそのまま渡すと対象数だけリクエストが同時に飛ぶ。
 * IAM のようにレート制限が低い API では、対象が増えるとスロットリングを
 * 誘発し、握りつぶされたエラーとして結果が欠落する（docs/specs/spec-jobs.md 2.5）。
 *
 * 入力順と戻り値の順序は一致する。
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  if (limit < 1) {
    throw new Error(`mapWithConcurrency requires limit >= 1, got ${limit}`)
  }

  const results: R[] = new Array<R>(items.length)
  let cursor = 0

  async function worker(): Promise<void> {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return

      // 直前の境界チェックで存在は保証されている
      results[index] = await fn(items[index] as T)
    }
  }

  const workerCount = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  return results
}
