/**
 * Cloudflare ダッシュボードの URL 組み立て。
 *
 * 同じ URL を web（管理 Credential の config_url・カードのリンク）と
 * scanner（スキャンで作成する Credential の config_url）の両方が書き込むため、
 * 文字列を各所にインラインで持たずここに集約する（形式変更時の乖離防止）。
 * 純粋関数のみでクライアントコンポーネントからも import できる。
 */

export function cloudflareDashboardUrl(accountId: string): string {
  return `https://dash.cloudflare.com/${encodeURIComponent(accountId)}`
}

/** アカウントの API トークン一覧ページ（Manage Account → Account API Tokens） */
export function cloudflareApiTokensUrl(accountId: string): string {
  return `${cloudflareDashboardUrl(accountId)}/api-tokens`
}
