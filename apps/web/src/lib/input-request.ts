import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import {
  assertCanSendInputRequest,
  db,
  declineInputRequest,
  InputRequestError,
  sendInputRequest,
  users,
  type InputRequestMessage,
  type InputRequestSummary,
  type NonSystemActor,
} from '@seiton/db'
import { describeError } from '@seiton/shared/describe-error'
import { getSlackClient } from './slack'
import { findSlackUserIdByEmail, resolveSlackMember } from './slack-members'
import { buildInputRequestBlocks, escapeMrkdwn, inputRequestFallbackText, mrkdwnCode } from './slack-messages'
import { getWebUrl } from './web-url'

/** Slack の都合で依頼を送れなかった。メッセージは画面にそのまま出す */
export class InputRequestDeliveryError extends Error {
  constructor(
    message: string,
    public readonly code: 'NO_SLACK_ACCOUNT' | 'SLACK_ERROR',
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'InputRequestDeliveryError'
  }
}

type RequestActor = NonSystemActor & { actorId: string }

/** 入力の依頼を送れる設定になっているか */
export function canSendInputRequests(): boolean {
  return Boolean(process.env['SLACK_BOT_TOKEN'])
}

/** Slack の呼び出しの失敗を、利用者に見せる理由に置き換える */
async function callSlack<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (err) {
    throw new InputRequestDeliveryError('Slack に送れませんでした。時間をおいてやり直してください', 'SLACK_ERROR', {
      cause: err,
    })
  }
}

function dmSender(slackUserId: string) {
  const webUrl = getWebUrl()
  return async (message: InputRequestMessage) => {
    await callSlack(() =>
      getSlackClient().chat.postMessage({
        channel: slackUserId,
        text: inputRequestFallbackText(message),
        blocks: buildInputRequestBlocks(message, webUrl),
        unfurl_links: false,
      }),
    )
  }
}

/** 画面から、選んだメンバーに Location の情報の入力を依頼する */
export async function requestInput(params: {
  organizationId: string
  locationId: string
  requestedTo: string
  actor: RequestActor
}): Promise<InputRequestSummary> {
  // 上限を超えた人の分まで Slack に問い合わせると、ほかの人の依頼が Slack の回数の制限に当たる
  await assertCanSendInputRequest(params.organizationId, params.actor.actorId)
  const target = await db.query.users.findFirst({
    columns: { email: true },
    where: and(
      eq(users.id, params.requestedTo),
      eq(users.organizationId, params.organizationId),
      isNull(users.removedAt),
    ),
  })
  if (!target) throw new InputRequestError('選んだ人は、この組織のメンバーではありません', 'TARGET_NOT_A_MEMBER')

  const slackUserId = await callSlack(() => findSlackUserIdByEmail(target.email))
  if (!slackUserId) {
    throw new InputRequestDeliveryError(
      '選んだ人の Slack アカウントが見つかりません。seiton と同じメールアドレスで Slack を使っているか確かめてください',
      'NO_SLACK_ACCOUNT',
    )
  }
  return sendInputRequest({ ...params, send: dmSender(slackUserId) })
}

/** Slack で依頼された人が、ほかの人に転送する */
export async function forwardInputRequest(params: {
  organizationId: string
  locationId: string
  targetSlackUserId: string
  actor: RequestActor
}): Promise<void> {
  const { targetSlackUserId, ...rest } = params
  await assertCanSendInputRequest(params.organizationId, params.actor.actorId)
  // DM には Location の名前とパスが載るため、同じ組織のメンバーにだけ送る
  const target = await callSlack(() => resolveSlackMember(targetSlackUserId))
  if (target?.organizationId !== params.organizationId) {
    throw new InputRequestError('選んだ人は、この組織のメンバーではありません', 'TARGET_NOT_A_MEMBER')
  }
  await sendInputRequest({ ...rest, requestedTo: target.userId, isForward: true, send: dmSender(targetSlackUserId) })
}

/** Slack で依頼された人が「わからない」と答える。依頼した人に DM で知らせる */
export async function declineInput(params: {
  organizationId: string
  locationId: string
  actor: RequestActor
}): Promise<void> {
  const { identifier, declinedByName, requesterEmail } = await declineInputRequest(params)
  if (!requesterEmail) return

  // 回答は Task 画面にも出るため、知らせられなくても失敗にしない
  try {
    const slackUserId = await findSlackUserIdByEmail(requesterEmail)
    if (!slackUserId) return
    await getSlackClient().chat.postMessage({
      channel: slackUserId,
      text: `${escapeMrkdwn(declinedByName)} さんは、${mrkdwnCode(identifier)} が何のキーか分からないとのことです。<${getWebUrl()}/inbox?tab=unlinked|Task 画面>から、ほかの人に依頼できます。`,
      unfurl_links: false,
    })
  } catch (err) {
    console.error('[input-request] Failed to notify the requester:', describeError(err))
  }
}

/** 該当しなければ null を返す */
export function inputRequestErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof InputRequestError) {
    const status = {
      LOCATION_NOT_FOUND: 404,
      ALREADY_LINKED: 409,
      TARGET_NOT_A_MEMBER: 400,
      REQUEST_NOT_CURRENT: 409,
      TOO_MANY_REQUESTS: 429,
    }
    return NextResponse.json({ error: err.message, code: err.code }, { status: status[err.code] })
  }
  if (err instanceof InputRequestDeliveryError) {
    if (err.cause) console.error('[input-request] Slack request failed:', describeError(err.cause))
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.code === 'SLACK_ERROR' ? 502 : 409 })
  }
  return null
}
