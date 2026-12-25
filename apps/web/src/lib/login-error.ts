/**
 * ログイン画面（/login）の error クエリで受け取るコードと、画面に出す文言。
 *
 * コードは URL から届く任意の文字列なので、画面にはそのまま出さず、ここで引いた固定の文言だけを表示する。
 */

/** 個人の Google アカウント（Google Workspace などの組織に属さないアカウント）を拒否したとき */
export const WORKSPACE_ACCOUNT_REQUIRED_ERROR = 'WorkspaceAccountRequired'

const WORKSPACE_ACCOUNT_REQUIRED_MESSAGE =
  '個人の Google アカウントではサインインできません。会社や組織で管理されている Google アカウント（Google Workspace など）でサインインしてください。'

/** 管理者が無効化したユーザーのサインインを拒否したとき */
export const ACCOUNT_DEACTIVATED_ERROR = 'AccountDeactivated'

const ACCOUNT_DEACTIVATED_MESSAGE =
  'このアカウントは無効化されているため、サインインできません。組織の管理者にお問い合わせください。'

/** 上記以外（Google 側での中断など、Auth.js が付けるコード）のとき */
const GENERIC_LOGIN_ERROR_MESSAGE = 'サインインできませんでした。もう一度お試しください。'

// NOTE: オブジェクトではなく Map で引く（'constructor' などプロトタイプ由来のキーを拾わないため）
const LOGIN_ERROR_MESSAGES = new Map<string, string>([
  [WORKSPACE_ACCOUNT_REQUIRED_ERROR, WORKSPACE_ACCOUNT_REQUIRED_MESSAGE],
  [ACCOUNT_DEACTIVATED_ERROR, ACCOUNT_DEACTIVATED_MESSAGE],
])

/**
 * error クエリの値から、ログイン画面に表示する文言を返す。エラーが無ければ null
 */
export function loginErrorMessage(code: string | string[] | undefined): string | null {
  const value = Array.isArray(code) ? code[0] : code
  if (!value) return null
  return LOGIN_ERROR_MESSAGES.get(value) ?? GENERIC_LOGIN_ERROR_MESSAGE
}
