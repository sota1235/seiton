/** 外部のサービス（GitHub・Slack）に載せる seiton の URL。リクエストのホスト名は書き換えられるため使わない */
export function getWebUrl(): string {
  const url = process.env['AUTH_URL'] ?? process.env['NEXTAUTH_URL']
  if (!url) throw new Error('AUTH_URL is not configured')
  return new URL(url).origin
}
