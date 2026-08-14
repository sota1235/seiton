import { createPrivateKey } from 'node:crypto'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/github-private-key` として
// サーバーサイドからのみ import すること。

const PEM_PATTERN = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/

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
  // .env や JSON からコピーした literal な "\n" / "\r\n" を実改行に戻す
  const unescaped = input.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')

  const match = PEM_PATTERN.exec(unescaped)
  if (!match) return null
  const label = match[1]
  const base64Body = (match[2] ?? '').replace(/\s+/g, '')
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
