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

/**
 * API で受け取る permissions.details の上限。任意のキーと入れ子を受け付ける項目のため、
 * 入れ子の深さと、JSON にしたときの文字数で決める。
 * スキャナが書き込む内容はこの検証を通らない（大きさは接続先が決める）
 */
export const PERMISSION_DETAILS_MAX_DEPTH = 8
export const PERMISSION_DETAILS_MAX_LENGTH = 10_000

/**
 * JSON の値の入れ子が maxDepth 段より深いか。配列とオブジェクトを 1 段と数える。
 * 深い入れ子でスタックがあふれないよう、再帰を使わずに 1 段ずつ調べる
 */
export function exceedsJsonDepth(value: unknown, maxDepth: number): boolean {
  const isContainer = (node: unknown): node is object => node !== null && typeof node === 'object'
  let level = isContainer(value) ? [value] : []
  for (let depth = 1; level.length > 0; depth++) {
    if (depth > maxDepth) return true
    const next: object[] = []
    for (const node of level) {
      for (const child of Array.isArray(node) ? node : Object.values(node)) {
        if (isContainer(child)) next.push(child)
      }
    }
    level = next
  }
  return false
}

/** permissions.details が上限に収まっているか */
export function isPermissionDetailsWithinLimits(details: unknown): boolean {
  // 深さを先に確かめる。深い入れ子は JSON.stringify でもスタックがあふれる
  if (exceedsJsonDepth(details, PERMISSION_DETAILS_MAX_DEPTH)) return false
  return JSON.stringify(details).length <= PERMISSION_DETAILS_MAX_LENGTH
}
