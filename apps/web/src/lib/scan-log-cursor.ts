import { z } from 'zod'
import type { ScanLogCursor } from '@seiton/db'
import { idSchema } from './schemas'

/**
 * スキャン履歴一覧のキーセットカーソルを API クエリパラメータ向けに
 * 不透明な文字列へエンコード・デコードする。
 */
export function encodeScanLogCursor(cursor: ScanLogCursor): string {
  return Buffer.from(
    JSON.stringify({ s: cursor.startedAt.toISOString(), i: cursor.id }),
  ).toString('base64url')
}

const cursorPayloadSchema = z.object({
  s: z.string().datetime().pipe(z.coerce.date()),
  i: idSchema,
})

export function decodeScanLogCursor(value: string): ScanLogCursor | null {
  try {
    const parsed = cursorPayloadSchema.safeParse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    )
    if (!parsed.success) return null
    return { startedAt: parsed.data.s, id: parsed.data.i }
  } catch {
    return null
  }
}
