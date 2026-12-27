/**
 * Devin の画面の URL。web（管理 Credential の config_url）と scanner（スキャンで登録する
 * Credential / Location の config_url）の両方が書き込むため、ここに集約する。
 * どちらも、開いた人が選択中の組織の設定ページになる（組織を指定できる URL は公開されていない）。
 */

const DEVIN_APP_URL = 'https://app.devin.ai'

/** service user と API キーの管理ページ（Settings → Devin API） */
export function devinApiSettingsUrl(): string {
  return `${DEVIN_APP_URL}/settings/devin-api`
}

/** Secrets の管理ページ（Settings → Secrets） */
export function devinSecretsUrl(): string {
  return `${DEVIN_APP_URL}/settings/secrets`
}
