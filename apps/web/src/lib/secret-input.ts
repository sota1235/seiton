import { NextResponse } from 'next/server'
import { containsSecretValue } from '@seiton/shared'

/** 画面にそのまま表示するメッセージ。入力された値は含めない */
export const SECRET_INPUT_ERROR =
  'キーやトークンの値とみられる文字列が入っているため、保存しませんでした。値を消して、もう一度保存してください。キーを区別するには末尾の 4 文字を使います。'

function hasSecretValue(value: unknown): boolean {
  if (typeof value === 'string') return containsSecretValue(value)
  if (Array.isArray(value)) return value.some(hasSecretValue)
  if (value !== null && typeof value === 'object') return Object.values(value).some(hasSecretValue)
  return false
}

/**
 * 値を受け取ってよい項目。最上位の項目名で指定し、ボディ全体が認証情報なら 'all' にする。
 * 暗号化して credentials DB に保存する認証情報の登録にだけ使う
 */
export type SecretFields = readonly string[] | 'all'

/**
 * リクエストボディにキーの値が紛れていれば 400 を返す（「NHI の値は DB に保存しない」）。
 * runRoute が一律に呼ぶ。ボディを直接読むルート（`readJsonBody` / `req.json()`）は自分で呼ぶこと（secret-input.test.ts で検査する）
 */
export function secretInputResponse(body: unknown, secretFields: SecretFields = []): NextResponse | null {
  if (secretFields === 'all') return null
  const target =
    body !== null && typeof body === 'object' && !Array.isArray(body)
      ? Object.entries(body)
          .filter(([key]) => !secretFields.includes(key))
          .map(([, value]) => value)
      : body
  return hasSecretValue(target)
    ? NextResponse.json({ error: SECRET_INPUT_ERROR, code: 'SECRET_DETECTED' }, { status: 400 })
    : null
}
