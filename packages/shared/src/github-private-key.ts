import { createHash, createPrivateKey, createPublicKey } from 'node:crypto'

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
 * GitHub App 秘密鍵のフィンガープリント。
 *
 * **GitHub App の設定ページに表示される値と同じ形式**（公開鍵の DER を SHA-256 で
 * ハッシュし base64 エンコードした 44 文字）を返す。GitHub のドキュメントが
 * 検証用に案内している以下のコマンドと同じ計算をしている:
 *
 * ```
 * openssl rsa -in PATH_TO_PEM_FILE -pubout -outform DER | openssl sha256 -binary | openssl base64
 * ```
 *
 * 管理 Credential の identifier_hint に格納する。画面の値と GitHub の設定ページを
 * 突き合わせて「どの鍵か」を判別できるようにするためで、あわせて環境変数・
 * アップロードされた鍵が差し替わったこと（＝ローテーション）の検知にも使う。
 * GitHub は同一 App のまま鍵だけをローテーションするため、App ID では鍵単位の
 * 同一性を追えない（spec-integration-credential-self-management.md §5.1・§5.5）。
 *
 * 入力の表記ゆれで値が変わらないよう、正規化してから公開鍵を導出する。
 * 正規化できない鍵は null を返す。フィンガープリントは公開鍵のハッシュであり
 * シークレット値ではない（GitHub も UI 上に表示している）。
 */
export function githubPrivateKeyFingerprint(input: string): string | null {
  const normalized = normalizeGitHubAppPrivateKey(input)
  if (!normalized) return null

  try {
    // openssl rsa -pubout -outform DER 相当（SubjectPublicKeyInfo の DER）
    const publicKeyDer = createPublicKey(normalized).export({ type: 'spki', format: 'der' })
    return createHash('sha256').update(publicKeyDer).digest('base64')
  } catch {
    return null
  }
}
