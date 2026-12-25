/**
 * セッションを DB と照らし合わせられなかったとき（DB に接続できない等）の扱いに使う値。
 * 判定そのものは session-token.ts が行う。proxy からも読み込むため、このファイルは
 * DB などサーバー専用のモジュールに依存させないこと
 */

/**
 * `session.error` に入る値。このときのセッションはユーザーを特定する情報を持たず、
 * proxy と API は 503 を返す
 */
export const SESSION_CHECK_UNAVAILABLE = 'SessionCheckUnavailable'

/** 503 の本文に使う、利用者向けの文言 */
export const SESSION_CHECK_UNAVAILABLE_MESSAGE =
  'サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。'

/**
 * 503 に付けるヘッダー。少し待てば通る想定であることを伝え、この応答を途中のキャッシュに
 * 残させない（残ると、DB が戻った後もエラーが返り続ける）
 */
export const SESSION_CHECK_UNAVAILABLE_HEADERS = {
  'Retry-After': '5',
  'Cache-Control': 'no-store',
} as const
