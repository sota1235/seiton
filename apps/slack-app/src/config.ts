function requireEnv(key: string): string {
  const value = process.env[key]
  if (!value) {
    throw new Error(`${key} environment variable is required`)
  }
  return value
}

export const config = {
  get SLACK_BOT_TOKEN() {
    return requireEnv('SLACK_BOT_TOKEN')
  },
  get SLACK_SIGNING_SECRET() {
    return requireEnv('SLACK_SIGNING_SECRET')
  },
  get WEB_API_BASE_URL() {
    return process.env['WEB_API_BASE_URL'] ?? 'http://localhost:3000'
  },
  get INTERNAL_API_SECRET() {
    return requireEnv('INTERNAL_API_SECRET')
  },
  /**
   * web が IAP で保護されている場合に、IAP 通過用 self-signed JWT の audience（web の URL）を指定する。
   * 未設定の場合はトークンを付与しない（ローカル開発時）
   */
  get WEB_API_ID_TOKEN_AUDIENCE() {
    return process.env['WEB_API_ID_TOKEN_AUDIENCE']
  },
  get PORT() {
    return parseInt(process.env['PORT'] ?? '3001', 10)
  },
  // NOTE: 操作対象の組織は slack-app では持たない。web が自身の設定（SLACK_ORGANIZATION_ID）で
  // 決めるため、slack-app から組織を指定することはできない（docs/spec-web.md §3.8）
}
