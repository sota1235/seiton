/**
 * Slack から戻ってくる JSON 文字列（action.value / view.private_metadata）の検証。
 *
 * これらは自前で組み立てて Slack に預けた値だが、モーダルの世代違いや
 * 実装変更の過渡期には想定と異なる形が戻りうる。JSON.parse をそのまま
 * 型アサーションで通すと、undefined を後段まで運んで実行時に落ちるため、
 * ここで形を確認して不正なら null を返す。
 *
 * slack-app は Zod に依存していないため、対象が数フィールドであることを踏まえ
 * 手書きのガードで済ませている。
 */

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** 依頼の DM のボタンと、モーダルの private_metadata に載せる値 */
export type InputRequestPayload = {
  locationId: string
}

export function parseInputRequestPayload(raw: string): InputRequestPayload | null {
  const locationId = parseJsonObject(raw)?.['locationId']
  return nonEmptyString(locationId) ? { locationId } : null
}
