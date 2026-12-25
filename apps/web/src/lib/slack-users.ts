import { findUserBySlackUserId, linkSlackUserByEmail } from '@seiton/db'
import { getSlackClient } from './slack'

/** users.email（varchar(254)）の上限。これを超える値は照合しない */
const MAX_EMAIL_LENGTH = 254

/**
 * Slack のユーザーを、その組織の seiton ユーザーに対応付けて返す。
 *
 * Slack からの操作（enrichment の回答）を監査ログに「誰が行ったか」として残し、
 * 登録した Credential の管理者にするために使う。
 *
 * 1. すでに対応付いていれば（users.slack_user_id）そのユーザーを返す
 * 2. なければ Slack のプロフィールから確認済みのメールアドレスを取得し、同じ組織で
 *    メールアドレスが一致するユーザーに対応付ける（以後は 1 で引ける）
 *
 * 対応するユーザーがいない場合（seiton にサインインしたことがない人）や、Slack に
 * 問い合わせできなかった場合は null を返す。操作者を特定できないことを理由に
 * 回答そのものを止めないよう、Slack 側の失敗は例外にしない。
 *
 * メールアドレスは web が Slack に直接問い合わせて取得する。呼び出し元（slack-app）から
 * 受け取るのは Slack のユーザー ID だけで、メールアドレスの申告は受け付けない。
 */
export async function resolveSlackUser(params: {
  organizationId: string
  slackUserId: string
}): Promise<{ id: string } | null> {
  const { organizationId, slackUserId } = params

  const linked = await findUserBySlackUserId(organizationId, slackUserId)
  if (linked) return linked

  const email = await fetchConfirmedSlackEmail(slackUserId)
  if (!email) return null

  return linkSlackUserByEmail({ organizationId, email, slackUserId })
}

/**
 * Slack のユーザーの確認済みメールアドレスを返す（取得できない・信頼できない場合は null）。
 *
 * メールアドレスの取得には Bot Token Scope の `users:read.email` が必要。
 * 付与されていない場合、Slack はメールアドレスを含めずに応答するため null になる。
 */
async function fetchConfirmedSlackEmail(slackUserId: string): Promise<string | null> {
  let user
  try {
    const response = await getSlackClient().users.info({ user: slackUserId })
    user = response.user
  } catch (err) {
    console.error(`[slack-users] Failed to look up the Slack user ${slackUserId}:`, err)
    return null
  }

  if (!user || user.id !== slackUserId) return null
  // 削除済みのアカウント・bot・他ワークスペースのユーザー（Slack コネクト）は対応付けない
  if (user.deleted || user.is_bot || user.is_stranger) return null

  const email = user.profile?.email
  if (typeof email !== 'string' || email.length === 0) {
    // 原因に気づけるようログに残す（スコープが無くても Slack はエラーにせず、メールアドレスを省いて応答する）
    console.warn(
      `[slack-users] The profile of the Slack user ${slackUserId} has no email address. ` +
        'The bot token may lack the users:read.email scope.',
    )
    return null
  }
  // 本人が受信を確認していないメールアドレスでは対応付けない
  if (user.is_email_confirmed !== true) {
    console.warn(`[slack-users] The email address of the Slack user ${slackUserId} is not confirmed.`)
    return null
  }
  if (email.length > MAX_EMAIL_LENGTH) return null
  return email
}
