/** Slack の users.info / users.lookupByEmail が返すユーザーのうち、判定に使う項目 */
export type SlackUserProfile = {
  team_id?: string
  enterprise_user?: { teams?: string[] }
  deleted?: boolean
  is_bot?: boolean
  is_restricted?: boolean
  is_ultra_restricted?: boolean
}

/**
 * seiton のメンバーとして扱える人か。bot・退職者・ゲスト・ほかのワークスペースの人は、
 * メールアドレスが一致しても除く（ADR 035）
 */
export function isSlackMember(user: SlackUserProfile, workspaceId: string): boolean {
  // Enterprise Grid では、team_id が App のワークスペースと違うことがある
  const inWorkspace = user.team_id === workspaceId || user.enterprise_user?.teams?.includes(workspaceId)
  return Boolean(inWorkspace) && !user.deleted && !user.is_bot && !user.is_restricted && !user.is_ultra_restricted
}
