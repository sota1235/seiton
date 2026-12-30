import { originPatternFor } from './origin'

/**
 * chrome.permissions の必要最小限のインターフェース（テストで差し替え可能にする）
 */
export type PermissionsApi = {
  contains(permissions: { origins: string[] }): Promise<boolean>
  request(permissions: { origins: string[] }): Promise<boolean>
  remove(permissions: { permissions: string[] }): Promise<boolean>
}

function defaultApi(): PermissionsApi {
  return chrome.permissions as PermissionsApi
}

/** 接続先 Origin への host permission が付与済みか */
export async function hasHostPermission(
  baseUrl: string,
  api: PermissionsApi = defaultApi(),
): Promise<boolean> {
  return api.contains({ origins: [originPatternFor(baseUrl)] })
}

/**
 * 接続先 Origin への host permission を実行時に要求する。
 * manifest の optional_host_permissions の範囲内でのみ許可され、
 * ユーザー操作（クリック等）のハンドラ内から呼ぶ必要がある。
 * 付与された権限は静的な host_permissions と同じ扱い
 * （拡張発 fetch の CORS / SameSite 免除・Cookie 送信）で、以後永続する
 */
export async function requestHostPermission(
  baseUrl: string,
  api: PermissionsApi = defaultApi(),
): Promise<boolean> {
  return api.request({ origins: [originPatternFor(baseUrl)] })
}

/** 接続診断のために得た cookies 権限を返す */
export async function releaseCookiesPermission(api: PermissionsApi = defaultApi()): Promise<boolean> {
  return api.remove({ permissions: ['cookies'] }).catch(() => false)
}

/**
 * 同期の案内のために、SaaS への権限を要求する。先に cookies 権限を返し、SaaS の Cookie を読める状態を作らない。
 * 更新後も Chrome が古い Service Worker を動かし続け、更新時の後始末が働かないことがあるため、ここでも行う
 */
export async function requestPromptAccess(origins: string[], api: PermissionsApi = defaultApi()): Promise<boolean> {
  await releaseCookiesPermission(api)
  return api.request({ origins })
}
