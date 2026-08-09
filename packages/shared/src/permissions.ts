/**
 * identity_credentials.permissions (jsonb) の形。
 *
 * source によってレンダリングを切り替える設計になっており、
 * 手入力（Web フォーム / Slack モーダル）は 'manual'、
 * スキャナが収集したものは 'scanner' を使う。
 */
export type ManualPermissions = {
  source: 'manual'
  freeText: string
}

/**
 * 権限欄の自由入力を permissions jsonb の形に変換する。
 *
 * UI 側は 1 行のテキスト入力だが、API / DB が受け取るのはオブジェクトなので、
 * 送信直前にこの関数を通す。空文字・空白のみの場合は undefined を返し、
 * リクエストボディから除外できるようにしている。
 */
export function toManualPermissions(freeText: string | null | undefined): ManualPermissions | undefined {
  const trimmed = freeText?.trim()
  if (!trimmed) return undefined
  return { source: 'manual', freeText: trimmed }
}
