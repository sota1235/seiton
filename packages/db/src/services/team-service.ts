import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { teams } from '../schema/teams'
import { teamMembers } from '../schema/team-members'
import { identityCredentials } from '../schema/identity-credentials'
import { notes } from '../schema/notes'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { userBelongsToOrg } from './tenant-validation'

export class TeamServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'DUPLICATE_NAME' | 'ALREADY_MEMBER',
  ) {
    super(message)
    this.name = 'TeamServiceError'
  }
}

export type CreateTeamParams = {
  organizationId: string
  name: string
  description?: string | null
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type UpdateTeamParams = {
  teamId: string
  organizationId: string
  updates: {
    name?: string
    description?: string | null
  }
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type DeleteTeamParams = {
  teamId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type AddTeamMemberParams = {
  teamId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type RemoveTeamMemberParams = {
  teamId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type GitHubTeamInput = {
  name: string
  description: string | null
}

export type SyncTeamsFromGitHubParams = {
  organizationId: string
  /** "all" = sync all teams, "selected" = sync only specified teams */
  mode: 'all' | 'selected'
  /** GitHub から取得したチーム一覧 */
  gitHubTeams: GitHubTeamInput[]
  /** mode=selected の場合、同期対象のチーム名リスト */
  selectedTeamNames?: string[]
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type SyncTeamsFromGitHubResult = {
  created: number
  skipped: number
  createdTeams: { id: string; name: string }[]
  skippedTeams: string[]
}

export async function createTeam(params: CreateTeamParams) {
  const { organizationId, name, description, actorType, actorId } = params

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
        actorType,
        actorId,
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
  const { teamId, organizationId, updates, actorType, actorId } = params

  const existing = await db.query.teams.findFirst({
    where: and(
      eq(teams.id, teamId),
      eq(teams.organizationId, organizationId),
    ),
  })

  if (!existing) {
    throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')
  }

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
        actorType,
        actorId,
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
  const { teamId, organizationId, actorType, actorId } = params

  const existing = await db.query.teams.findFirst({
    where: and(
      eq(teams.id, teamId),
      eq(teams.organizationId, organizationId),
    ),
  })

  if (!existing) {
    throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')
  }

  await db.transaction(async (tx) => {
    // Clear ownerTeamId on credentials that reference this team
    await tx
      .update(identityCredentials)
      .set({ ownerTeamId: null, updatedAt: new Date() })
      .where(eq(identityCredentials.ownerTeamId, teamId))

    // Clear ownerTeamId on notes that reference this team (FK violation を防ぐ)
    await tx
      .update(notes)
      .set({ ownerTeamId: null, updatedAt: new Date() })
      .where(eq(notes.ownerTeamId, teamId))

    // Remove all team members
    await tx
      .delete(teamMembers)
      .where(eq(teamMembers.teamId, teamId))

    // Delete the team
    await tx
      .delete(teams)
      .where(eq(teams.id, teamId))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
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
  const { teamId, userId, organizationId, actorType, actorId } = params

  const team = await db.query.teams.findFirst({
    where: and(
      eq(teams.id, teamId),
      eq(teams.organizationId, organizationId),
    ),
  })

  if (!team) {
    throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')
  }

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
        actorType,
        actorId,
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
  const { teamId, userId, organizationId, actorType, actorId } = params

  const team = await db.query.teams.findFirst({
    where: and(
      eq(teams.id, teamId),
      eq(teams.organizationId, organizationId),
    ),
  })

  if (!team) {
    throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')
  }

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
        actorType,
        actorId,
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
  const { organizationId, mode, gitHubTeams, selectedTeamNames, actorType, actorId } = params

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
          actorType,
          actorId,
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
