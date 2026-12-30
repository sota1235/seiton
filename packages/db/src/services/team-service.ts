import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { teams } from '../schema/teams'
import { teamMembers } from '../schema/team-members'
import { teamSlackChannels } from '../schema/team-slack-channels'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { notes } from '../schema/notes'
import { createAuditLog } from '../audit-log-helper'
import type { Actor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { userBelongsToOrg } from './tenant-validation'

export class TeamServiceError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'NOT_FOUND'
      | 'DUPLICATE_NAME'
      | 'ALREADY_MEMBER'
      | 'FORBIDDEN'
      | 'DUPLICATE_CHANNEL'
      | 'TOO_MANY_CHANNELS',
  ) {
    super(message)
    this.name = 'TeamServiceError'
  }
}

export async function findOwnedTeam(teamId: string, organizationId: string) {
  const team = await db.query.teams.findFirst({
    where: and(
      eq(teams.id, teamId),
      eq(teams.organizationId, organizationId),
    ),
  })
  if (!team) {
    throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')
  }
  return team
}

export type TeamRequester = { teamId: string; organizationId: string; userId: string; role: UserRole }

/** チームに任せている設定を変更できるか。org admin とそのチームのメンバーができる */
export async function canManageTeam({ teamId, userId, role }: TeamRequester): Promise<boolean> {
  if (role === 'admin') return true
  const member = await db.query.teamMembers.findFirst({
    columns: { id: true },
    where: and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)),
  })
  return member !== undefined
}

export type CreateTeamParams = {
  actor: Actor
  organizationId: string
  name: string
  description?: string | null
}

export type UpdateTeamParams = {
  actor: Actor
  teamId: string
  organizationId: string
  updates: {
    name?: string
    description?: string | null
  }
}

export type DeleteTeamParams = {
  actor: Actor
  teamId: string
  organizationId: string
}

export type AddTeamMemberParams = {
  actor: Actor
  teamId: string
  userId: string
  organizationId: string
}

export type RemoveTeamMemberParams = {
  actor: Actor
  teamId: string
  userId: string
  organizationId: string
}

export type GitHubTeamInput = {
  name: string
  description: string | null
}

export type SyncTeamsFromGitHubParams = {
  actor: Actor
  organizationId: string
  /** "all" = sync all teams, "selected" = sync only specified teams */
  mode: 'all' | 'selected'
  /** GitHub から取得したチーム一覧 */
  gitHubTeams: GitHubTeamInput[]
  /** mode=selected の場合、同期対象のチーム名リスト */
  selectedTeamNames?: string[]
}

export type SyncTeamsFromGitHubResult = {
  created: number
  skipped: number
  createdTeams: { id: string; name: string }[]
  skippedTeams: string[]
}

export async function createTeam(params: CreateTeamParams) {
  const { organizationId, name, description, actor } = params

  // Check for duplicate name within organization
  const existing = await db.query.teams.findFirst({
    where: and(
      eq(teams.organizationId, organizationId),
      eq(teams.name, name),
    ),
  })

  if (existing) {
    throw new TeamServiceError('同じ名前のチームが既に存在します', 'DUPLICATE_NAME')
  }

  const teamId = createId()

  return db.transaction(async (tx) => {
    const [newTeam] = await tx
      .insert(teams)
      .values({
        id: teamId,
        organizationId,
        name,
        description: description ?? null,
      })
      .returning()

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_CREATE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        after: { name, description: description ?? null },
      },
      tx,
    )

    return newTeam!
  })
}

export async function updateTeam(params: UpdateTeamParams) {
  const { teamId, organizationId, updates, actor } = params

  const existing = await findOwnedTeam(teamId, organizationId)

  // Check for duplicate name if name is being updated
  if (updates.name && updates.name !== existing.name) {
    const duplicate = await db.query.teams.findFirst({
      where: and(
        eq(teams.organizationId, organizationId),
        eq(teams.name, updates.name),
      ),
    })

    if (duplicate) {
      throw new TeamServiceError('同じ名前のチームが既に存在します', 'DUPLICATE_NAME')
    }
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}

  if (updates.name !== undefined) {
    before.name = existing.name
    after.name = updates.name
  }
  if (updates.description !== undefined) {
    before.description = existing.description
    after.description = updates.description
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(teams)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(teams.id, teamId))
      .returning()

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_UPDATE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        before,
        after,
      },
      tx,
    )

    return updated!
  })
}

export async function deleteTeam(params: DeleteTeamParams) {
  const { teamId, organizationId, actor } = params

  const existing = await findOwnedTeam(teamId, organizationId)

  await db.transaction(async (tx) => {
    // 削除の途中で通知チャンネルが追加され、外部キー違反になるのを防ぐ
    await tx.select({ id: teams.id }).from(teams).where(eq(teams.id, teamId)).for('update')

    // Clear ownerTeamId on credentials that reference this team
    await tx
      .update(identityCredentials)
      .set({ ownerTeamId: null, updatedAt: new Date() })
      .where(eq(identityCredentials.ownerTeamId, teamId))

    await tx
      .update(identityLocations)
      .set({ ownerTeamId: null, updatedAt: new Date() })
      .where(eq(identityLocations.ownerTeamId, teamId))

    // Clear ownerTeamId on notes that reference this team (FK violation を防ぐ)
    await tx
      .update(notes)
      .set({ ownerTeamId: null, updatedAt: new Date() })
      .where(eq(notes.ownerTeamId, teamId))

    // Remove all team members
    await tx
      .delete(teamMembers)
      .where(eq(teamMembers.teamId, teamId))

    // Remove notification channels
    await tx
      .delete(teamSlackChannels)
      .where(eq(teamSlackChannels.teamId, teamId))

    // Delete the team
    await tx
      .delete(teams)
      .where(eq(teams.id, teamId))

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_DELETE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        before: { name: existing.name },
      },
      tx,
    )
  })
}

export async function addTeamMember(params: AddTeamMemberParams) {
  const { teamId, userId, organizationId, actor } = params

  await findOwnedTeam(teamId, organizationId)

  // 他組織のユーザーをチームメンバーに追加できないようにする
  if (!(await userBelongsToOrg(userId, organizationId))) {
    throw new TeamServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  // Check if user is already a member
  const existingMember = await db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.teamId, teamId),
      eq(teamMembers.userId, userId),
    ),
  })

  if (existingMember) {
    throw new TeamServiceError('このユーザーは既にチームメンバーです', 'ALREADY_MEMBER')
  }

  const memberId = createId()

  return db.transaction(async (tx) => {
    const [newMember] = await tx
      .insert(teamMembers)
      .values({
        id: memberId,
        teamId,
        userId,
      })
      .returning()

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_MEMBER_ADD,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        after: { userId },
      },
      tx,
    )

    return newMember!
  })
}

export async function removeTeamMember(params: RemoveTeamMemberParams) {
  const { teamId, userId, organizationId, actor } = params

  await findOwnedTeam(teamId, organizationId)

  const existingMember = await db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.teamId, teamId),
      eq(teamMembers.userId, userId),
    ),
  })

  if (!existingMember) {
    throw new TeamServiceError('チームメンバーが見つかりません', 'NOT_FOUND')
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, teamId),
          eq(teamMembers.userId, userId),
        ),
      )

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_MEMBER_REMOVE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        before: { userId },
      },
      tx,
    )
  })
}

export async function syncTeamsFromGitHub(params: SyncTeamsFromGitHubParams): Promise<SyncTeamsFromGitHubResult> {
  const { organizationId, mode, gitHubTeams, selectedTeamNames, actor } = params

  // Determine which teams to sync
  const teamsToSync = mode === 'selected' && selectedTeamNames
    ? gitHubTeams.filter((t) => selectedTeamNames.includes(t.name))
    : gitHubTeams

  // Fetch existing teams for this organization
  const existingTeams = await db.query.teams.findMany({
    where: eq(teams.organizationId, organizationId),
    columns: { name: true },
  })
  const existingNames = new Set(existingTeams.map((t) => t.name))

  const result: SyncTeamsFromGitHubResult = {
    created: 0,
    skipped: 0,
    createdTeams: [],
    skippedTeams: [],
  }

  // 同期は「全部入るか、1 つも入らないか」にする。途中で失敗したときに
  // 中途半端に作られたチームが残ると、再実行時に skipped 扱いになって
  // 監査ログだけが欠けた状態が固定されるため。
  await db.transaction(async (tx) => {
    for (const ghTeam of teamsToSync) {
      // Team name max length is 50 in schema
      const teamName = ghTeam.name.slice(0, 50)

      if (existingNames.has(teamName)) {
        result.skipped++
        result.skippedTeams.push(teamName)
        continue
      }

      const teamId = createId()
      const description = ghTeam.description?.slice(0, 500) ?? null

      await tx.insert(teams).values({
        id: teamId,
        organizationId,
        name: teamName,
        description,
      })

      await createAuditLog(
        {
          organizationId,
          actor,
          action: AUDIT_ACTIONS.TEAM_SYNC_GITHUB,
          resourceType: RESOURCE_TYPES.TEAM,
          resourceId: teamId,
          after: { name: teamName, description, source: 'github' },
        },
        tx,
      )

      result.created++
      result.createdTeams.push({ id: teamId, name: teamName })
      existingNames.add(teamName)
    }
  })

  return result
}
