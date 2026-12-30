/**
 * seiton 接続先 URL の正規化と host permission 用マッチパターンの導出（純粋関数）。
 * chrome.* API には依存しないためユニットテストしやすい
 */

export class InvalidBaseUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidBaseUrlError'
  }
}

/**
 * 平文 http を許可するホスト名。
 * manifest の optional_host_permissions（wxt.config.ts）はここから生成するため、
 * ここで許可した URL は必ず chrome.permissions.request できる
 */
export const LOCAL_HTTP_HOSTNAMES = ['localhost', '127.0.0.1'] as const

/**
 * ユーザー入力を Origin（scheme://host[:port]）に正規化する。
 * パス・クエリ・末尾スラッシュは落とす。https、または localhost / 127.0.0.1 への http のみ許可
 */
export function normalizeBaseUrl(input: string): string {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    throw new InvalidBaseUrlError('URL を入力してください')
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new InvalidBaseUrlError('URL の形式が正しくありません（例: https://seiton.example.com）')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidBaseUrlError('http または https の URL を指定してください')
  }

  if (url.protocol === 'http:' && !(LOCAL_HTTP_HOSTNAMES as readonly string[]).includes(url.hostname)) {
    throw new InvalidBaseUrlError(
      `http は ${LOCAL_HTTP_HOSTNAMES.join(' / ')} にのみ使えます。それ以外は https の URL を指定してください`,
    )
  }

  return url.origin
}

/**
 * 接続先 Origin に対応する host permission のマッチパターン。
 * chrome.permissions.request / contains に渡す
 */
export function originPatternFor(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/*`
}
