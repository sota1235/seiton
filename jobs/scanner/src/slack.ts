import { isSlackMember, type SlackUserProfile } from '@seiton/shared/slack-member'

/** Slack の section は 3,000 文字まで。見出しと「ほか N 件」の分を空けておく */
const MAX_SECTION_LENGTH = 2_800

const SLACK_TIMEOUT_MS = 10_000

export type SlackBlock = { type: 'header' | 'section' | 'context'; [key: string]: unknown }
export type SlackMessage = { text: string; blocks: SlackBlock[] }

/** mrkdwn の制御文字を無効にする（名前に <!channel> などが含まれていても、メンションやリンクにしない） */
export function escapeMrkdwn(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** リンク。url がなければ文字だけにする */
export function link(url: string | null, label: string): string {
  // リンクの表示名に | があると、そこで区切られてしまう
  return url ? `<${url}|${escapeMrkdwn(label).replaceAll('|', '¦')}>` : escapeMrkdwn(label)
}

/** 見出しと箇条書き。文字数の上限を超える分と、total のうち lines にない分は「ほか N 件」にする */
export function listSection(title: string, lines: string[], total: number): SlackBlock {
  const shown: string[] = []
  let length = 0
  for (const line of lines) {
    length += line.length + 1
    if (length > MAX_SECTION_LENGTH) break
    shown.push(line)
  }
  const rest = total - shown.length
  if (rest > 0) shown.push(`ほか ${rest} 件`)
  return { type: 'section', text: { type: 'mrkdwn', text: `*${title}（${total} 件）*\n${shown.join('\n')}` } }
}

/** SEITON_WEB_URL からオリジンだけを取り出す。未設定・不正ならリンクを付けずに送る */
export function resolveWebUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null
  } catch {
    return null
  }
}

class SlackApiError extends Error {
  constructor(readonly code: string) {
    super(`Slack API error: ${code}`)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 呼び出しの上限に達したときだけ、待って 1 回やり直す（受け付けられていないため、二重には届かない） */
export async function callSlack<T>(token: string, method: string, body: object | URLSearchParams, retry = true): Promise<T> {
  const isForm = body instanceof URLSearchParams
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': isForm ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8',
    },
    body: isForm ? body.toString() : JSON.stringify(body),
    signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
  })
  if (res.status === 429 && retry) {
    const seconds = Number(res.headers.get('retry-after')) || 1
    await sleep(Math.min(seconds, 60) * 1000)
    return callSlack(token, method, body, false)
  }
  if (!res.ok) throw new Error(`Slack API returned HTTP ${res.status}`)
  // Slack は失敗しても HTTP 200 を返し、本文の ok / error で知らせる
  const json = (await res.json()) as { ok: boolean; error?: string } & T
  if (!json.ok) throw new SlackApiError(json.error ?? 'unknown')
  return json
}

export async function postMessage(token: string, channel: string, message: SlackMessage): Promise<void> {
  await callSlack(token, 'chat.postMessage', { channel, ...message, unfurl_links: false })
}

/** メールアドレスから、DM を送れる Slack のユーザーを引く。いなければ null */
export async function findSlackUserId(token: string, workspaceId: string, email: string): Promise<string | null> {
  try {
    // users.lookupByEmail は JSON の本文を受け付けない
    const { user } = await callSlack<{ user: SlackUserProfile & { id: string } }>(
      token,
      'users.lookupByEmail',
      new URLSearchParams({ email }),
    )
    return isSlackMember(user, workspaceId) ? user.id : null
  } catch (err) {
    if (err instanceof SlackApiError && err.code === 'users_not_found') return null
    throw err
  }
}
