import type { ScanLogCursor } from '@seiton/db'

/**
 * スキャン履歴一覧のキーセットカーソルを API クエリパラメータ向けに
 * 不透明な文字列へエンコード・デコードする。
 */
export function encodeScanLogCursor(cursor: ScanLogCursor): string {
  return Buffer.from(
    JSON.stringify({ s: cursor.startedAt.toISOString(), i: cursor.id }),
  ).toString('base64url')
}

export function decodeScanLogCursor(value: string): ScanLogCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
      s?: unknown
      i?: unknown
    }
    if (typeof parsed.s !== 'string' || typeof parsed.i !== 'string') return null
    if (parsed.i.length === 0 || parsed.i.length > 36) return null
    const startedAt = new Date(parsed.s)
    if (Number.isNaN(startedAt.getTime())) return null
    return { startedAt, id: parsed.i }
  } catch {
    return null
  }
}
