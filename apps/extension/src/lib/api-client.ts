import {
  EXTENSION_CLIENT_HEADER,
  EXTENSION_CLIENT_HEADER_VALUE,
  type SyncApplyResult,
  type SyncPreviewResult,
} from '@seiton/shared'
import type { SyncApplyPayload, SyncPayload } from '../schemas/sync-payload'

export type SessionInfo = {
  user: { id: string; name: string | null; email: string }
  organization: { id: string; name: string }
  role: 'admin' | 'member'
  /** 接続先で配布している拡張のバージョン。拡張を同梱していなければ null、古いサーバーなら省略される */
  latestExtensionVersion?: string | null
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/**
 * seiton の /api/extension/* を呼ぶ型付きクライアント。
 * background service worker から使う前提:
 * - credentials: 'include' で NextAuth セッション Cookie を送る
 *   （host_permissions を持つ拡張発リクエストは SameSite 制限を受けない）
 * - x-seiton-client ヘッダはサーバー側 withExtensionAuth の必須チェック対象
 */
export class SeitonApiClient {
  constructor(
    private readonly baseUrl: string,
    // fetch をそのまま持つと this.fetchFn() の this がクライアントになり、Chrome では
    // Illegal invocation で必ず失敗するため、関数で包む
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        credentials: 'include',
        // /api/extension/* は正常系でリダイレクトしない。リダイレクトが返るのは
        // 手前の Cloud IAP 等が認証ページへ飛ばしているときで、追従すると拡張に権限のない
        // accounts.google.com への cross-origin fetch となり「ネットワークエラー」に見えてしまう。
        // 追従せず opaqueredirect として受け取り、判別可能なエラーにする
        redirect: 'manual',
        headers: {
          [EXTENSION_CLIENT_HEADER]: EXTENSION_CLIENT_HEADER_VALUE,
          ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...init?.headers,
        },
      })
    } catch {
      throw new ApiError(`Could not reach ${this.baseUrl}`, 0, 'NETWORK_ERROR')
    }

    if (res.type === 'opaqueredirect') {
      throw new ApiError(
        `${this.baseUrl} が認証ページへリダイレクトしました（IAP 等のセッション切れの可能性）`,
        0,
        'REDIRECTED',
      )
    }

    if (!res.ok) {
      let message = `Request failed with status ${res.status}`
      let code: string | null = null
      try {
        const body = (await res.json()) as { error?: unknown; code?: unknown }
        if (typeof body.error === 'string') message = body.error
        if (typeof body.code === 'string') code = body.code
      } catch {
        // JSON でないエラーレスポンスはステータスのみで扱う
      }
      throw new ApiError(message, res.status, code)
    }

    return (await res.json()) as T
  }

  getSession(): Promise<SessionInfo> {
    return this.request<SessionInfo>('/api/extension/session')
  }

  previewSync(payload: SyncPayload): Promise<SyncPreviewResult> {
    return this.request<SyncPreviewResult>('/api/extension/sync/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }

  applySync(payload: SyncApplyPayload): Promise<{ result: SyncApplyResult }> {
    return this.request<{ result: SyncApplyResult }>('/api/extension/sync/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }
}
