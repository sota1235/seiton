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
  get PORT() {
    return parseInt(process.env['PORT'] ?? '3001', 10)
  },
  get DEFAULT_ORGANIZATION_ID() {
    return requireEnv('DEFAULT_ORGANIZATION_ID')
  },
  get PUBSUB_PROJECT_ID() {
    return process.env['PUBSUB_PROJECT_ID'] ?? 'seiton-local'
  },
  get PUBSUB_SUBSCRIPTION_RISK_FLAGGED() {
    return process.env['PUBSUB_SUBSCRIPTION_RISK_FLAGGED'] ?? 'risk-flagged-slack-app'
  },
}
