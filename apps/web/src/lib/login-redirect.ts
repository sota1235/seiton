export const CLI_AUTHORIZE_PATH = '/cli/authorize'
const DEFAULT_TARGET = '/inbox'

/**
 * ログイン後の遷移先を決める。
 * `callbackUrl` は URL から渡される信頼できない値のため、CLI の承認画面だけを許可し、
 * それ以外（外部サイトを含む）は既定の画面にする
 */
export function loginRedirectTarget(callbackUrl: unknown): string {
  return typeof callbackUrl === 'string' && callbackUrl.startsWith(`${CLI_AUTHORIZE_PATH}?`)
    ? callbackUrl
    : DEFAULT_TARGET
}
