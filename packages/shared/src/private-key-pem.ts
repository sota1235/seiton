import { createPrivateKey, type KeyObject } from 'node:crypto'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、サーバーサイドからのみ import すること。

/**
 * 受け付ける秘密鍵の最大文字数。
 * RSA 4096bit の PEM でも 3KB 程度のため、literal な `\n` でエスケープされた分を
 * 見込んでも十分な余裕がある。
 */
export const PRIVATE_KEY_MAX_LENGTH = 16384

// NOTE: 本文（base64）は正規表現で舐めず indexOf で切り出す。
// `-----BEGIN X-----([\s\S]*?)-----END X-----` のような書き方は END が見つからない
// 入力に対してバックトラックが二次オーダーになり、長い文字列でイベントループを止める。
const BEGIN_PATTERN = /-----BEGIN ([A-Z0-9 ]+)-----/

/** normalizePrivateKeyPem が失敗した理由。UI やログで原因を切り分けるために返す */
export type PrivateKeyPemError =
  | 'too_long'
  | 'missing_begin_marker'
  | 'missing_end_marker'
  | 'invalid_body'
  | 'unparsable'

export type PrivateKeyPemResult =
  | { ok: true; pem: string; keyObject: KeyObject }
  | { ok: false; error: PrivateKeyPemError }

/**
 * 秘密鍵 PEM を正規化し、パース可能か検証する。
 *
 * コピー & ペーストで壊れがちな形（literal な `\n`、改行のスペース化・欠落、CRLF 等）を
 * 修復した上で Node の crypto でパースし、PKCS#8 形式の PEM に変換して返す。
 */
export function normalizePrivateKeyPem(input: string): PrivateKeyPemResult {
  if (input.length > PRIVATE_KEY_MAX_LENGTH) return { ok: false, error: 'too_long' }

  // .env や JSON からコピーした literal な "\n" / "\r\n" を実改行に戻す
  const unescaped = input.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')

  const begin = BEGIN_PATTERN.exec(unescaped)
  if (!begin) return { ok: false, error: 'missing_begin_marker' }
  const label = begin[1] as string

  const bodyStart = begin.index + begin[0].length
  const endIndex = unescaped.indexOf(`-----END ${label}-----`, bodyStart)
  if (endIndex === -1) return { ok: false, error: 'missing_end_marker' }

  const base64Body = unescaped.slice(bodyStart, endIndex).replace(/\s+/g, '')
  if (base64Body.length === 0 || /[^A-Za-z0-9+/=]/.test(base64Body)) {
    return { ok: false, error: 'invalid_body' }
  }

  // 改行が失われていても本文を 64 文字で折り返して PEM を再構築する
  const wrapped = base64Body.match(/.{1,64}/g)?.join('\n') ?? ''
  const pem = `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----\n`

  try {
    const keyObject = createPrivateKey(pem)
    return {
      ok: true,
      pem: keyObject.export({ type: 'pkcs8', format: 'pem' }) as string,
      keyObject,
    }
  } catch {
    return { ok: false, error: 'unparsable' }
  }
}
