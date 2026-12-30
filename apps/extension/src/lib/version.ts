/**
 * current が latest より古いか。Chrome の拡張のバージョンは、整数を 1〜4 個ドットでつないだもの。
 * 文字列のまま比べると 0.0.10 が 0.0.9 より古くなるため、数値で比べる
 */
export function isOlderVersion(current: string, latest: string): boolean {
  const a = current.split('.').map(Number)
  const b = latest.split('.').map(Number)
  // 読めない値で、更新が必要だと誤って案内しない
  if ([...a, ...b].some((part) => !Number.isInteger(part))) return false

  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff < 0
  }
  return false
}
