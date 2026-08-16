import { createHash, createPrivateKey } from 'node:crypto'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/github-private-key` として
// サーバーサイドからのみ import すること。

/**
 * 受け付ける秘密鍵の最大文字数。
 * RSA 4096bit の PEM でも 3KB 程度のため、literal な `\n` でエスケープされた分を
 * 見込んでも十分な余裕がある。API のバリデーション（Zod）でも同じ値を使う。
 */
export const GITHUB_PRIVATE_KEY_MAX_LENGTH = 16384

// NOTE: 本文（base64）は正規表現で舐めず indexOf で切り出す。
// `-----BEGIN X-----([\s\S]*?)-----END X-----` のような書き方は END が見つからない
// 入力に対してバックトラックが二次オーダーになり、長い文字列でイベントループを止める。
const BEGIN_PATTERN = /-----BEGIN ([A-Z0-9 ]+)-----/

/**
 * GitHub App の秘密鍵（PEM）を正規化し、パース可能か検証する。
 *
 * コピー & ペーストで壊れがちな形（literal な `\n`、改行のスペース化・欠落、CRLF 等）を
 * 修復した上で Node の crypto でパースし、octokit（WebCrypto）がそのまま扱える
 * PKCS#8 形式の PEM に変換して返す。
 *
 * パースできない場合（鍵の欠損・破損、RSA 以外の鍵、パスフレーズ付き鍵等）は null を返す。
 */
export function normalizeGitHubAppPrivateKey(input: string): string | null {
  if (input.length > GITHUB_PRIVATE_KEY_MAX_LENGTH) return null

  // .env や JSON からコピーした literal な "\n" / "\r\n" を実改行に戻す
  const unescaped = input.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')

  const begin = BEGIN_PATTERN.exec(unescaped)
  if (!begin) return null
  const label = begin[1] as string

  const bodyStart = begin.index + begin[0].length
  const endIndex = unescaped.indexOf(`-----END ${label}-----`, bodyStart)
  if (endIndex === -1) return null

  const base64Body = unescaped.slice(bodyStart, endIndex).replace(/\s+/g, '')
  if (base64Body.length === 0 || /[^A-Za-z0-9+/=]/.test(base64Body)) return null

  // 改行が失われていても本文を 64 文字で折り返して PEM を再構築する
  const wrapped = base64Body.match(/.{1,64}/g)?.join('\n') ?? ''
  const pem = `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----\n`

  try {
    const keyObject = createPrivateKey(pem)
    // GitHub App の秘密鍵は RSA（RS256 署名用）のみ
    if (keyObject.asymmetricKeyType !== 'rsa') return null
    return keyObject.export({ type: 'pkcs8', format: 'pem' }) as string
  } catch {
    return null
  }
}

/**
 * GitHub App 秘密鍵のフィンガープリント（`fp:` + SHA-256 の 16 進末尾 8 文字）。
 *
 * 管理 Credential の identifier_hint に格納し、環境変数の鍵が差し替わったこと
 * （＝ローテーション）の検知に使う。GitHub は同一 App のまま鍵だけをローテーション
 * するため、App ID では鍵単位の同一性を追えない
 * （spec-integration-credential-self-management.md §5.1・§5.5）。
 *
 * 入力の表記ゆれで値が変わらないよう、正規化（PKCS#8 PEM 化）してからハッシュを取る。
 * 正規化できない鍵は null を返す。フィンガープリントは鍵から一方向に導出した
 * ハッシュの一部でありシークレット値ではない。
 */
export function githubPrivateKeyFingerprint(input: string): string | null {
  const normalized = normalizeGitHubAppPrivateKey(input)
  if (!normalized) return null
  const digest = createHash('sha256').update(normalized).digest('hex')
  return `fp:${digest.slice(-8)}`
}
