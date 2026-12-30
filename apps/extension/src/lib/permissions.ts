import { originPatternFor } from './origin'

/**
 * chrome.permissions の必要最小限のインターフェース（テストで差し替え可能にする）
 */
export type PermissionsApi = {
  contains(permissions: { origins: string[] }): Promise<boolean>
  request(permissions: { origins: string[] }): Promise<boolean>
}

function defaultApi(): PermissionsApi {
  return chrome.permissions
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
