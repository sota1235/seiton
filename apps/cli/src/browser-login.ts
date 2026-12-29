import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { normalizeGCPServiceAccountEmail } from '@seiton/shared/gcp-service-account-email'
import { CliError, EXIT_CODES } from './errors'

/** ブラウザで承認し、loopback で一度きりのコードを受け取る（docs/specs/spec-cli.md §5.4） */

/** 承認待ちの上限。コードの有効期限（10 分）に合わせる */
const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000

type Approval = {
  code: string
  /** seiton が Cloud IAP の内側にあるとき、通過に使うサービスアカウント */
  iapServiceAccount: string | null
}
export type BrowserLoginResult = Approval & { codeVerifier: string }

/** 既定のブラウザで URL を開く。開けなくても、画面に出した URL を使えるため失敗は無視する */
export function openBrowser(url: string): void {
  const [command, args]: [string, string[]] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? // cmd の start は URL 中の & を区切りと解釈するため使わない
          // 作業ディレクトリに置かれた同名のファイルを実行しないよう、絶対パスで指定する
          [`${process.env['SystemRoot'] ?? 'C:\\Windows'}\\System32\\rundll32.exe`, ['url.dll,FileProtocolHandler', url]]
        : ['xdg-open', [url]]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => {})
  child.unref()
}

const page = (message: string) =>
  `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><title>seiton CLI</title><body style="font-family:sans-serif;padding:2rem"><h1>seiton CLI</h1><p>${message}</p></body></html>`

export async function waitForApproval(
  baseUrl: string,
  onUrl: (url: string) => void,
  timeoutMs = APPROVAL_TIMEOUT_MS,
): Promise<BrowserLoginResult> {
  const state = randomBytes(32).toString('base64url')
  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')

  let resolve!: (approval: Approval) => void
  let reject!: (error: CliError) => void
  const approval = new Promise<Approval>((onApproved, onFailed) => {
    resolve = onApproved
    reject = onFailed
  })
  const server = createServer((req, res) => {
    const respond = (status: number, message: string, done?: () => void) => {
      res.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        Connection: 'close',
      })
      res.end(page(message), done)
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    // state が違うリクエストは他のページやプロセスからのものなので、無視して待ち続ける
    if (req.method !== 'GET' || url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
      respond(404, 'このページは使えません。')
      return
    }
    const code = url.searchParams.get('code')
    if (code) {
      const iapServiceAccount = normalizeGCPServiceAccountEmail(url.searchParams.get('iap_service_account'))
      respond(200, '承認を受け付けました。このタブを閉じて、ターミナルに戻ってください。', () =>
        resolve({ code, iapServiceAccount }),
      )
      return
    }
    respond(200, 'ログインをキャンセルしました。このタブを閉じてください。', () =>
      reject(new CliError('LOGIN_DENIED', 'The login was canceled in the browser.', EXIT_CODES.AUTH)),
    )
  })

  const timer = setTimeout(
    () =>
      reject(
        new CliError('LOGIN_TIMEOUT', 'Timed out waiting for approval. Run `seiton auth login` again.', EXIT_CODES.AUTH),
      ),
    timeoutMs,
  )
  try {
    await new Promise<void>((listening, failed) => {
      server.once('error', failed)
      server.listen(0, '127.0.0.1', listening)
    })
    const url = new URL('/cli/authorize', baseUrl)
    url.search = new URLSearchParams({
      port: String((server.address() as AddressInfo).port),
      state,
      code_challenge: codeChallenge,
      // リフレッシュトークンを扱えることを伝える。0.1.0 は送らない
      v: '2',
    }).toString()
    onUrl(url.toString())
    return { ...(await approval), codeVerifier }
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }
}
