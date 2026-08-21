import { createHash, createPublicKey } from 'node:crypto'
import { PRIVATE_KEY_MAX_LENGTH, normalizePrivateKeyPem, type PrivateKeyPemError } from './private-key-pem'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/github-private-key` として
// サーバーサイドからのみ import すること。

/**
 * 受け付ける秘密鍵の最大文字数。API のバリデーション（Zod）でも同じ値を使う。
 */
export const GITHUB_PRIVATE_KEY_MAX_LENGTH = PRIVATE_KEY_MAX_LENGTH

/**
 * GitHub App の秘密鍵（PEM）を正規化し、パース可能か検証する。
 *
 * コピー & ペーストで壊れがちな形（literal な `\n`、改行のスペース化・欠落、CRLF 等）を
 * 修復した上で Node の crypto でパースし、octokit（WebCrypto）がそのまま扱える
 * PKCS#8 形式の PEM に変換して返す。
 *
 * パースできない場合（鍵の欠損・破損、RSA 以外の鍵、パスフレーズ付き鍵等）は null を返す。
 */
export type GitHubPrivateKeyError = PrivateKeyPemError | 'not_rsa_key'

export type GitHubPrivateKeyResult = { ok: true; pem: string } | { ok: false; error: GitHubPrivateKeyError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const GITHUB_PRIVATE_KEY_ERROR_MESSAGES: Record<GitHubPrivateKeyError, string> = {
  too_long: '秘密鍵が長すぎます。GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください',
  missing_begin_marker:
    '秘密鍵に "-----BEGIN ... -----" がありません。GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください',
  missing_end_marker: '秘密鍵に "-----END ... -----" がありません。途中で切れている可能性があります',
  invalid_body: '秘密鍵の本文が壊れています。.pem ファイルの内容をそのまま貼り付けてください',
  unparsable: '秘密鍵をパースできません。鍵が壊れているか、パスフレーズ付きの鍵の可能性があります',
  not_rsa_key: 'RSA 以外の鍵です。GitHub App の秘密鍵は RSA のみ対応しています',
}

export function normalizeGitHubAppPrivateKeyDetailed(input: string): GitHubPrivateKeyResult {
  const result = normalizePrivateKeyPem(input)
  if (!result.ok) return { ok: false, error: result.error }
  // GitHub App の秘密鍵は RSA（RS256 署名用）のみ
  if (result.keyObject.asymmetricKeyType !== 'rsa') return { ok: false, error: 'not_rsa_key' }
  return { ok: true, pem: result.pem }
}

export function normalizeGitHubAppPrivateKey(input: string): string | null {
  const result = normalizeGitHubAppPrivateKeyDetailed(input)
  return result.ok ? result.pem : null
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
