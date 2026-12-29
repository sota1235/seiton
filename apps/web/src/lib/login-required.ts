/**
 * ログインしていない API のリクエストに返す内容。入口（proxy.ts）が 401 で返す。
 *
 * API をログイン画面へ送らないのは、画面の fetch がリダイレクトを追い、ログイン画面（200）を
 * 「保存できた」と受け取ってしまうため（docs/adr/042-session-absolute-lifetime.md）。
 *
 * 文言は、保存に失敗した画面がそのまま表示する。読み込み直すと入力が消えるため、
 * 別のタブでログインし直すよう案内する（Cookie はタブをまたいで共有される）
 */
export const LOGIN_REQUIRED_CODE = 'LOGIN_REQUIRED'
export const LOGIN_REQUIRED_MESSAGE = 'ログインが切れています。別のタブでログインし直してから、やり直してください'

/**
 * API の応答が、ログインしていないことによる拒否かを確かめる。
 * 応答の本文は複製して読むので、呼び出し側はこのあとも本文を読める
 */
export async function isLoginRequired(res: Response): Promise<boolean> {
  if (res.status !== 401) return false
  const data: unknown = await res
    .clone()
    .json()
    .catch(() => null)
  return (data as { code?: unknown } | null)?.code === LOGIN_REQUIRED_CODE
}
