import { WebClient } from '@slack/web-api'

let slackClient: WebClient | null = null

export function getSlackClient(): WebClient {
  if (!slackClient) {
    const token = process.env['SLACK_BOT_TOKEN']
    if (!token) {
      throw new Error('SLACK_BOT_TOKEN is not set')
    }
    slackClient = new WebClient(token)
  }
  return slackClient
}

export async function lookupSlackUserByEmail(email: string): Promise<string | null> {
  const client = getSlackClient()
  try {
    const result = await client.users.lookupByEmail({ email })
    return result.user?.id ?? null
  } catch {
    return null
  }
}
