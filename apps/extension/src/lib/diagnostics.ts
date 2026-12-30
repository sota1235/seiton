import { EXTENSION_CLIENT_HEADER, EXTENSION_CLIENT_HEADER_VALUE } from '@seiton/shared'
import { originPatternFor } from './origin'

/** 応答しない接続先を待つ間に Service Worker が止められると、結果を返せず cookies 権限も返せない */
const PROBE_TIMEOUT_MS = 10_000

/**
 * 接続トラブルの切り分け用レポート。popup からコピーして共有できるテキストを作る。
 * Cookie は名前と属性だけを扱い、値は絶対に読まない・載せない
 */

export type ProbeResult =
  | { kind: 'response'; type: string; status: number; iapGenerated: boolean; contentType: string | null; bodySnippet: string | null }
  | { kind: 'error'; name: string; message: string }

export type CookieSummary = {
  name: string
  secure: boolean
  httpOnly: boolean
  sameSite: string
  partitioned: boolean
  expiresInMinutes: number | null
}

export type DiagnosticsReport = {
  extensionVersion: string
  /** この拡張が Origin ヘッダとして送る値。サーバーの EXTENSION_ALLOWED_ORIGINS と突き合わせる */
  extensionOrigin: string
  baseUrl: string
  hostPermissionGranted: boolean
  health: ProbeResult
  session: ProbeResult
  cookies: CookieSummary[] | { error: string }
}

export type DiagnosticsDeps = {
  fetchFn: typeof fetch
  permissionsContains: (origins: string[]) => Promise<boolean>
  getCookies: (baseUrl: string) => Promise<chrome.cookies.Cookie[]>
  extensionVersion: string
  extensionOrigin: string
  now?: () => number
}

/** Cookie 名は先頭部分だけ残す（IAP の Cookie 名は末尾にハッシュが付くため識別には十分） */
function abbreviateCookieName(name: string): string {
  return name.length > 24 ? `${name.slice(0, 24)}…` : name
}

export function summarizeCookies(cookies: chrome.cookies.Cookie[], nowMs: number): CookieSummary[] {
  return cookies.map((c) => ({
    name: abbreviateCookieName(c.name),
    secure: c.secure,
    httpOnly: c.httpOnly,
    sameSite: c.sameSite,
    partitioned: c.partitionKey !== undefined && c.partitionKey !== null,
    expiresInMinutes:
      c.expirationDate === undefined ? null : Math.round((c.expirationDate * 1000 - nowMs) / 60_000),
  }))
}

async function probe(fetchFn: typeof fetch, url: string, init: RequestInit): Promise<ProbeResult> {
  try {
    const res = await fetchFn(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    let bodySnippet: string | null = null
    const contentType = res.type === 'opaqueredirect' ? null : res.headers.get('content-type')
    // 成功した応答（session）には氏名とメールアドレスが入るため、本文を載せるのはエラーのときだけにする
    if (res.type !== 'opaqueredirect' && res.status >= 400 && contentType && /json|text/.test(contentType)) {
      try {
        // シークレットが含まれることはない想定だが、念のため先頭 200 文字に限定する
        bodySnippet = (await res.text()).slice(0, 200)
      } catch {
        bodySnippet = null
      }
    }
    return {
      kind: 'response',
      type: res.type,
      status: res.status,
      // Cloud IAP が生成した応答（ログインへのリダイレクトや 403）にはこのヘッダが付く
      iapGenerated: res.headers.get('x-goog-iap-generated-response') === 'true',
      contentType,
      bodySnippet,
    }
  } catch (err) {
    return {
      kind: 'error',
      name: err instanceof Error ? err.name : 'Error',
      message: err instanceof Error ? err.message : String(err),
    }
  }
}

export async function runDiagnostics(baseUrl: string, deps: DiagnosticsDeps): Promise<DiagnosticsReport> {
  const hostPermissionGranted = await deps.permissionsContains([originPatternFor(baseUrl)])

  const health = await probe(deps.fetchFn, `${baseUrl}/api/health`, { credentials: 'omit' })
  const session = await probe(deps.fetchFn, `${baseUrl}/api/extension/session`, {
    credentials: 'include',
    headers: { [EXTENSION_CLIENT_HEADER]: EXTENSION_CLIENT_HEADER_VALUE },
  })

  let cookies: DiagnosticsReport['cookies']
  try {
    cookies = summarizeCookies(await deps.getCookies(baseUrl), (deps.now ?? Date.now)())
  } catch (err) {
    cookies = { error: err instanceof Error ? err.message : String(err) }
  }

  return {
    extensionVersion: deps.extensionVersion,
    extensionOrigin: deps.extensionOrigin,
    baseUrl,
    hostPermissionGranted,
    health,
    session,
    cookies,
  }
}

function formatProbe(label: string, p: ProbeResult): string {
  if (p.kind === 'error') return `${label}: EXCEPTION ${p.name}: ${p.message}`
  const parts = [`type=${p.type}`, `status=${p.status}`, `iap=${p.iapGenerated}`]
  if (p.contentType) parts.push(`content-type=${p.contentType}`)
  if (p.bodySnippet) parts.push(`body=${JSON.stringify(p.bodySnippet)}`)
  return `${label}: ${parts.join(' ')}`
}

/** 共有用のプレーンテキスト */
export function formatDiagnostics(r: DiagnosticsReport): string {
  const lines = [
    `seiton sync ${r.extensionVersion}`,
    `extensionOrigin: ${r.extensionOrigin}  ← サーバーの許可リストと完全一致する必要がある値（GET には付かない）`,
    `baseUrl: ${r.baseUrl}`,
    `hostPermission: ${r.hostPermissionGranted ? 'granted' : 'MISSING'}`,
    formatProbe('GET /api/health (no cookies)', r.health),
    formatProbe('GET /api/extension/session (with cookies)', r.session),
  ]
  if ('error' in r.cookies) {
    lines.push(`cookies: ERROR ${r.cookies.error}`)
  } else if (r.cookies.length === 0) {
    lines.push('cookies: (none visible to the extension)')
  } else {
    lines.push('cookies:')
    for (const c of r.cookies) {
      lines.push(
        `  - ${c.name} secure=${c.secure} httpOnly=${c.httpOnly} sameSite=${c.sameSite} partitioned=${c.partitioned}` +
          (c.expiresInMinutes === null ? ' session' : ` expiresIn=${c.expiresInMinutes}m`),
      )
    }
  }
  return lines.join('\n')
}
