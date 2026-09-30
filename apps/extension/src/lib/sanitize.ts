import { EXTENSION_SYNC_LIMITS } from '@seiton/shared'

/**
 * サニタイズ済みのマスクヒント（末尾数文字の英数字のみ）。
 * この branded type は sanitizeHint() だけが生成できる。アダプタは DOM から
 * 読んだ生テキストを直接ペイロードに載せられず、必ずこの関数を通る
 * （シークレット全文の混入を型レベルで防ぐ多層防御の1層目）
 */
export type MaskedHint = string & { readonly __brand: 'MaskedHint' }

const HINT_LENGTH = 4

/**
 * DOM から読んだマスク表示テキスト（例: "secret_…3kfa", "ntn_••••abcd"）から
 * 末尾の英数字 4 文字だけを取り出す。英数字が 1 文字もなければ null。
 *
 * どれだけ長い入力（全文シークレットを含む）が来ても、出力は最大 4 文字であり
 * EXTENSION_SYNC_LIMITS.IDENTIFIER_HINT を超えることはない
 */
export function sanitizeHint(raw: string): MaskedHint | null {
  const alphanumerics = raw.replace(/[^A-Za-z0-9]/g, '')
  if (alphanumerics.length === 0) return null

  const hint = alphanumerics.slice(-HINT_LENGTH)
  // 不変条件: サーバー側スキーマの上限を絶対に超えない
  if (hint.length > EXTENSION_SYNC_LIMITS.IDENTIFIER_HINT) {
    throw new Error('sanitizeHint invariant violated')
  }
  return hint as MaskedHint
}
