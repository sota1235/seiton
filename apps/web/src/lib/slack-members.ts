import type { UsersInfoResponse } from '@slack/web-api'
import { findActiveUserByEmail } from '@seiton/db'
import { getSlackClient, slackErrorCode } from './slack'

export type SlackMember = { userId: string; organizationId: string }

let teamId: string | null = null

/** Slack App が入っているワークスペースの ID。トークンは環境に 1 つなので、一度だけ取得する */
async function getTeamId(): Promise<string> {
  if (!teamId) {
    const { team_id } = await getSlackClient().auth.test()
    if (!team_id) throw new Error('auth.test did not return team_id')
    teamId = team_id
  }
  return teamId
}

/**
 * seiton のメンバーとして扱える人か。bot・退職者・ゲスト・ほかのワークスペースの人は、
 * メールアドレスが一致しても除く（ADR 035）
 */
function isEligible(user: NonNullable<UsersInfoResponse['user']>, workspaceId: string): boolean {
  // Enterprise Grid では、team_id が App のワークスペースと違うことがある
  const inWorkspace = user.team_id === workspaceId || user.enterprise_user?.teams?.includes(workspaceId)
  return Boolean(inWorkspace) && !user.deleted && !user.is_bot && !user.is_restricted && !user.is_ultra_restricted
}

/**
 * Slack のユーザーを、メールアドレスで seiton の在籍中のメンバーに対応付ける。
 *
 * 1 人が在籍できる組織は 1 つなので、組織も決まる。対応は保存せず、毎回確かめる（ADR 035）。
 * Slack に確かめられないときは、メンバーでないことにせず例外を投げる
 */
export async function resolveSlackMember(slackUserId: string): Promise<SlackMember | null> {
  const [workspaceId, response] = await Promise.all([
    getTeamId(),
    getSlackClient()
      .users.info({ user: slackUserId })
      .catch((err: unknown) => {
        const code = slackErrorCode(err)
        if (code === 'user_not_found' || code === 'user_not_visible') return null
        throw err
      }),
  ])
  if (!response) return null
  const user = response.user
  if (!user) throw new Error('users.info did not return a user')
  if (!isEligible(user, workspaceId)) return null

  const email = user.profile?.email
  if (!email) {
    // users:read.email の権限がないと、Slack はエラーにせずメールアドレスを省いて返す
    throw new Error('users.info did not return an email (is the users:read.email scope granted?)')
  }

  const member = await findActiveUserByEmail(email)
  return member && { userId: member.id, organizationId: member.organizationId }
}

/** メールアドレスから、DM を送れる Slack のユーザーの ID を引く。いなければ null */
export async function findSlackUserIdByEmail(email: string): Promise<string | null> {
  const [workspaceId, response] = await Promise.all([
    getTeamId(),
    getSlackClient()
      .users.lookupByEmail({ email })
      .catch((err: unknown) => {
        if (slackErrorCode(err) === 'users_not_found') return null
        throw err
      }),
  ])
  const user = response?.user
  return user?.id && isEligible(user, workspaceId) ? user.id : null
}
