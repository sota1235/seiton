import { and, eq, ilike, inArray, sql } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { notes } from '../schema/notes'
import { noteCredentials } from '../schema/note-credentials'
import { noteLocations } from '../schema/note-locations'
import { noteAdmins } from '../schema/note-admins'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { credentialAdmins } from '../schema/credential-admins'
import { locationAdmins } from '../schema/location-admins'
import { teams } from '../schema/teams'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { userBelongsToOrg, teamBelongsToOrg } from './tenant-validation'

export class NoteServiceError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'NOT_FOUND'
      | 'DUPLICATE_TITLE'
      | 'FORBIDDEN'
      | 'LAST_ADMIN'
      | 'ALREADY_ADMIN',
  ) {
    super(message)
    this.name = 'NoteServiceError'
  }
}

type ActorParams = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type NoteCategory = 'system' | 'project' | 'team' | 'audit' | 'other'
export type NoteStatus = 'active' | 'archived'
export type NoteSensitivityLevel = 'critical' | 'high' | 'medium' | 'low'

// 機密性レベルの強さ（大きいほど高い）。実効値の解決で「最も高い値」を選ぶために使う
const SENSITIVITY_RANK: Record<NoteSensitivityLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
}

/**
 * ノートの変更操作に対するリソースレベル認可（docs/spec-note.md §4.4）。
 * ロールベースの権限に加え、「そのノートの管理者 or org admin」のみ変更を許可する。
 */
export async function assertNoteManageable(
  noteId: string,
  organizationId: string,
  userId: string | null,
  role: 'admin' | 'member',
): Promise<void> {
  const note = await db.query.notes.findFirst({
    columns: { id: true },
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  if (role === 'admin') return

  if (userId) {
    const admin = await db.query.noteAdmins.findFirst({
      columns: { id: true },
      where: and(eq(noteAdmins.noteId, noteId), eq(noteAdmins.userId, userId)),
    })
    if (admin) return
  }

  throw new NoteServiceError('このノートを変更する権限がありません', 'FORBIDDEN')
}

async function findActiveTitleConflict(
  organizationId: string,
  title: string,
  excludeNoteId?: string,
): Promise<boolean> {
  const existing = await db.query.notes.findFirst({
    columns: { id: true },
    where: and(
      eq(notes.organizationId, organizationId),
      eq(notes.title, title),
      eq(notes.status, 'active'),
    ),
  })
  return existing !== undefined && existing.id !== excludeNoteId
}

/** credentialIds がすべて組織に属することを検証し、見つからない ID があれば NOT_FOUND を投げる */
async function assertCredentialsBelongToOrg(credentialIds: string[], organizationId: string): Promise<void> {
  if (credentialIds.length === 0) return
  const rows = await db.query.identityCredentials.findMany({
    columns: { id: true },
    where: and(
      inArray(identityCredentials.id, credentialIds),
      eq(identityCredentials.organizationId, organizationId),
    ),
  })
  if (rows.length !== new Set(credentialIds).size) {
    throw new NoteServiceError('Credential が見つかりません', 'NOT_FOUND')
  }
}

/** locationIds がすべて組織に属することを検証し、見つからない ID があれば NOT_FOUND を投げる */
async function assertLocationsBelongToOrg(locationIds: string[], organizationId: string): Promise<void> {
  if (locationIds.length === 0) return
  const rows = await db.query.identityLocations.findMany({
    columns: { id: true },
    where: and(
      inArray(identityLocations.id, locationIds),
      eq(identityLocations.organizationId, organizationId),
    ),
  })
  if (rows.length !== new Set(locationIds).size) {
    throw new NoteServiceError('Location が見つかりません', 'NOT_FOUND')
  }
}

export type CreateNoteParams = {
  organizationId: string
  title: string
  description?: string | null
  body?: string | null
  category?: NoteCategory
  sensitivityLevel?: NoteSensitivityLevel | null
  ownerTeamId?: string | null
  rotationPeriodDays?: number | null
  referenceUrl?: string | null
  credentialIds?: string[]
  locationIds?: string[]
  adminUserIds?: string[]
  /** 作成者。自動的にノート管理者に追加される */
  createdByUserId: string
} & ActorParams

export async function createNote(params: CreateNoteParams) {
  const {
    organizationId, title, description, body, category, sensitivityLevel,
    ownerTeamId, rotationPeriodDays, referenceUrl,
    credentialIds = [], locationIds = [], adminUserIds = [],
    createdByUserId, actorType, actorId,
  } = params

  if (await findActiveTitleConflict(organizationId, title)) {
    throw new NoteServiceError('同じタイトルのノートが既に存在します', 'DUPLICATE_TITLE')
  }

  if (ownerTeamId && !(await teamBelongsToOrg(ownerTeamId, organizationId))) {
    throw new NoteServiceError('チームが見つかりません', 'NOT_FOUND')
  }

  // 作成者は自動的に管理者に追加する（管理者不在のノートを作らないため）
  const adminIds = [...new Set([createdByUserId, ...adminUserIds])]
  for (const userId of adminIds) {
    if (!(await userBelongsToOrg(userId, organizationId))) {
      throw new NoteServiceError('ユーザーが見つかりません', 'NOT_FOUND')
    }
  }

  const uniqueCredentialIds = [...new Set(credentialIds)]
  const uniqueLocationIds = [...new Set(locationIds)]
  await assertCredentialsBelongToOrg(uniqueCredentialIds, organizationId)
  await assertLocationsBelongToOrg(uniqueLocationIds, organizationId)

  const noteId = createId()

  return db.transaction(async (tx) => {
    const [newNote] = await tx
      .insert(notes)
      .values({
        id: noteId,
        organizationId,
        title,
        description: description ?? null,
        body: body ?? null,
        category: category ?? 'other',
        sensitivityLevel: sensitivityLevel ?? null,
        ownerTeamId: ownerTeamId ?? null,
        rotationPeriodDays: rotationPeriodDays ?? null,
        referenceUrl: referenceUrl ?? null,
        createdBy: createdByUserId,
        updatedBy: createdByUserId,
      })
      .returning()

    await tx.insert(noteAdmins).values(
      adminIds.map((userId) => ({ id: createId(), noteId, userId })),
    )

    if (uniqueCredentialIds.length > 0) {
      await tx.insert(noteCredentials).values(
        uniqueCredentialIds.map((credentialId) => ({ id: createId(), noteId, credentialId })),
      )
    }
    if (uniqueLocationIds.length > 0) {
      await tx.insert(noteLocations).values(
        uniqueLocationIds.map((locationId) => ({ id: createId(), noteId, locationId })),
      )
    }

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_CREATE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        after: {
          title,
          category: category ?? 'other',
          adminUserIds: adminIds,
          credentialIds: uniqueCredentialIds,
          locationIds: uniqueLocationIds,
        },
      },
      tx,
    )

    // メンバー側にも記録し、Credential / Location の履歴画面から辿れるようにする
    for (const credentialId of uniqueCredentialIds) {
      await createAuditLog(
        {
          organizationId,
          actorType,
          actorId,
          action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          resourceId: credentialId,
          after: { noteId, noteTitle: title },
        },
        tx,
      )
    }
    for (const locationId of uniqueLocationIds) {
      await createAuditLog(
        {
          organizationId,
          actorType,
          actorId,
          action: AUDIT_ACTIONS.NOTE_LOCATION_ADD,
          resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
          resourceId: locationId,
          after: { noteId, noteTitle: title },
        },
        tx,
      )
    }

    return newNote!
  })
}

export type UpdateNoteParams = {
  noteId: string
  organizationId: string
  /** リソースレベル認可用（docs/spec-note.md §4.4） */
  requesterUserId: string | null
  requesterRole: 'admin' | 'member'
  updates: {
    title?: string
    description?: string | null
    body?: string | null
    category?: NoteCategory
    sensitivityLevel?: NoteSensitivityLevel | null
    ownerTeamId?: string | null
    rotationPeriodDays?: number | null
    referenceUrl?: string | null
    status?: NoteStatus
  }
} & ActorParams

/** 実効値（リスク評価・通知先）に影響するカラム。note-updated イベントの発行判定に使う */
const EFFECTIVE_VALUE_FIELDS = ['sensitivityLevel', 'rotationPeriodDays', 'ownerTeamId', 'status'] as const

export async function updateNote(params: UpdateNoteParams) {
  const { noteId, organizationId, requesterUserId, requesterRole, updates, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const existing = await db.query.notes.findFirst({
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!existing) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  // タイトル変更またはアーカイブ解除時、active な同名ノートとの衝突をチェックする
  const nextTitle = updates.title ?? existing.title
  const nextStatus = updates.status ?? existing.status
  if (nextStatus === 'active' && (updates.title !== undefined || updates.status !== undefined)) {
    if (await findActiveTitleConflict(organizationId, nextTitle, noteId)) {
      throw new NoteServiceError('同じタイトルのノートが既に存在します', 'DUPLICATE_TITLE')
    }
  }

  if (updates.ownerTeamId && !(await teamBelongsToOrg(updates.ownerTeamId, organizationId))) {
    throw new NoteServiceError('チームが見つかりません', 'NOT_FOUND')
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  for (const key of Object.keys(updates) as (keyof typeof updates)[]) {
    if (updates[key] !== undefined) {
      before[key] = existing[key]
      after[key] = updates[key]
    }
  }

  const effectiveValueChanged = EFFECTIVE_VALUE_FIELDS.some(
    (field) => updates[field] !== undefined && updates[field] !== existing[field],
  )

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(notes)
      .set({
        ...updates,
        updatedBy: requesterUserId,
        updatedAt: new Date(),
      })
      .where(eq(notes.id, noteId))
      .returning()

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_UPDATE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        before,
        after,
      },
      tx,
    )

    return row!
  })

  return { note: updated, effectiveValueChanged }
}

export type DeleteNoteParams = {
  noteId: string
  organizationId: string
} & ActorParams

export async function deleteNote(params: DeleteNoteParams) {
  const { noteId, organizationId, actorType, actorId } = params

  const existing = await db.query.notes.findFirst({
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!existing) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  const [memberCredentials, memberLocations] = await Promise.all([
    db.query.noteCredentials.findMany({
      columns: { credentialId: true },
      where: eq(noteCredentials.noteId, noteId),
    }),
    db.query.noteLocations.findMany({
      columns: { locationId: true },
      where: eq(noteLocations.noteId, noteId),
    }),
  ])

  await db.transaction(async (tx) => {
    // DB の ON DELETE CASCADE にも任せられるが、監査ログと同一トランザクションで明示的に消す
    await tx.delete(noteCredentials).where(eq(noteCredentials.noteId, noteId))
    await tx.delete(noteLocations).where(eq(noteLocations.noteId, noteId))
    await tx.delete(noteAdmins).where(eq(noteAdmins.noteId, noteId))
    await tx.delete(notes).where(eq(notes.id, noteId))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_DELETE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        before: {
          title: existing.title,
          credentialIds: memberCredentials.map((m) => m.credentialId),
          locationIds: memberLocations.map((m) => m.locationId),
        },
      },
      tx,
    )
  })

  return {
    deletedCredentialIds: memberCredentials.map((m) => m.credentialId),
    deletedLocationIds: memberLocations.map((m) => m.locationId),
  }
}

export type AddNoteMembersParams = {
  noteId: string
  organizationId: string
  requesterUserId: string | null
  requesterRole: 'admin' | 'member'
} & ActorParams

export async function addNoteCredentials(params: AddNoteMembersParams & { credentialIds: string[] }) {
  const { noteId, organizationId, credentialIds, requesterUserId, requesterRole, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const note = await db.query.notes.findFirst({
    columns: { id: true, title: true },
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  const uniqueIds = [...new Set(credentialIds)]
  await assertCredentialsBelongToOrg(uniqueIds, organizationId)

  const existing = await db.query.noteCredentials.findMany({
    columns: { credentialId: true },
    where: and(
      eq(noteCredentials.noteId, noteId),
      inArray(noteCredentials.credentialId, uniqueIds),
    ),
  })
  const existingIds = new Set(existing.map((e) => e.credentialId))
  const toAdd = uniqueIds.filter((id) => !existingIds.has(id))

  if (toAdd.length === 0) {
    return { added: 0, skipped: uniqueIds.length, addedCredentialIds: [] as string[] }
  }

  await db.transaction(async (tx) => {
    await tx.insert(noteCredentials).values(
      toAdd.map((credentialId) => ({ id: createId(), noteId, credentialId })),
    )

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        after: { credentialIds: toAdd },
      },
      tx,
    )

    for (const credentialId of toAdd) {
      await createAuditLog(
        {
          organizationId,
          actorType,
          actorId,
          action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          resourceId: credentialId,
          after: { noteId, noteTitle: note.title },
        },
        tx,
      )
    }
  })

  return { added: toAdd.length, skipped: uniqueIds.length - toAdd.length, addedCredentialIds: toAdd }
}

export async function removeNoteCredential(params: AddNoteMembersParams & { credentialId: string }) {
  const { noteId, organizationId, credentialId, requesterUserId, requesterRole, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const note = await db.query.notes.findFirst({
    columns: { id: true, title: true },
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  const link = await db.query.noteCredentials.findFirst({
    where: and(
      eq(noteCredentials.noteId, noteId),
      eq(noteCredentials.credentialId, credentialId),
    ),
  })
  if (!link) {
    throw new NoteServiceError('このノートに紐付いていません', 'NOT_FOUND')
  }

  await db.transaction(async (tx) => {
    await tx.delete(noteCredentials).where(eq(noteCredentials.id, link.id))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_REMOVE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        before: { credentialIds: [credentialId] },
      },
      tx,
    )
    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_REMOVE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: credentialId,
        before: { noteId, noteTitle: note.title },
      },
      tx,
    )
  })
}

export async function addNoteLocations(params: AddNoteMembersParams & { locationIds: string[] }) {
  const { noteId, organizationId, locationIds, requesterUserId, requesterRole, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const note = await db.query.notes.findFirst({
    columns: { id: true, title: true },
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  const uniqueIds = [...new Set(locationIds)]
  await assertLocationsBelongToOrg(uniqueIds, organizationId)

  const existing = await db.query.noteLocations.findMany({
    columns: { locationId: true },
    where: and(
      eq(noteLocations.noteId, noteId),
      inArray(noteLocations.locationId, uniqueIds),
    ),
  })
  const existingIds = new Set(existing.map((e) => e.locationId))
  const toAdd = uniqueIds.filter((id) => !existingIds.has(id))

  if (toAdd.length === 0) {
    return { added: 0, skipped: uniqueIds.length, addedLocationIds: [] as string[] }
  }

  await db.transaction(async (tx) => {
    await tx.insert(noteLocations).values(
      toAdd.map((locationId) => ({ id: createId(), noteId, locationId })),
    )

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_LOCATION_ADD,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        after: { locationIds: toAdd },
      },
      tx,
    )

    for (const locationId of toAdd) {
      await createAuditLog(
        {
          organizationId,
          actorType,
          actorId,
          action: AUDIT_ACTIONS.NOTE_LOCATION_ADD,
          resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
          resourceId: locationId,
          after: { noteId, noteTitle: note.title },
        },
        tx,
      )
    }
  })

  return { added: toAdd.length, skipped: uniqueIds.length - toAdd.length, addedLocationIds: toAdd }
}

export async function removeNoteLocation(params: AddNoteMembersParams & { locationId: string }) {
  const { noteId, organizationId, locationId, requesterUserId, requesterRole, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const note = await db.query.notes.findFirst({
    columns: { id: true, title: true },
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  const link = await db.query.noteLocations.findFirst({
    where: and(
      eq(noteLocations.noteId, noteId),
      eq(noteLocations.locationId, locationId),
    ),
  })
  if (!link) {
    throw new NoteServiceError('このノートに紐付いていません', 'NOT_FOUND')
  }

  await db.transaction(async (tx) => {
    await tx.delete(noteLocations).where(eq(noteLocations.id, link.id))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_LOCATION_REMOVE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        before: { locationIds: [locationId] },
      },
      tx,
    )
    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_LOCATION_REMOVE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: locationId,
        before: { noteId, noteTitle: note.title },
      },
      tx,
    )
  })
}

export type NoteAdminParams = {
  noteId: string
  userId: string
  organizationId: string
  requesterUserId: string | null
  requesterRole: 'admin' | 'member'
} & ActorParams

export async function addNoteAdmin(params: NoteAdminParams) {
  const { noteId, userId, organizationId, requesterUserId, requesterRole, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  if (!(await userBelongsToOrg(userId, organizationId))) {
    throw new NoteServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.noteAdmins.findFirst({
    where: and(eq(noteAdmins.noteId, noteId), eq(noteAdmins.userId, userId)),
  })
  if (existing) {
    throw new NoteServiceError('このユーザーは既に管理者です', 'ALREADY_ADMIN')
  }

  return db.transaction(async (tx) => {
    const [newAdmin] = await tx
      .insert(noteAdmins)
      .values({ id: createId(), noteId, userId })
      .returning()

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_ADMIN_ADD,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        after: { userId },
      },
      tx,
    )

    return newAdmin!
  })
}

export async function removeNoteAdmin(params: NoteAdminParams) {
  const { noteId, userId, organizationId, requesterUserId, requesterRole, actorType, actorId } = params

  await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const admins = await db.query.noteAdmins.findMany({
    columns: { id: true, userId: true },
    where: eq(noteAdmins.noteId, noteId),
  })

  const target = admins.find((a) => a.userId === userId)
  if (!target) {
    throw new NoteServiceError('管理者が見つかりません', 'NOT_FOUND')
  }

  // 管理者不在のノートを作らないため、最後の 1 人は削除できない
  if (admins.length <= 1) {
    throw new NoteServiceError('最後の管理者は削除できません', 'LAST_ADMIN')
  }

  await db.transaction(async (tx) => {
    await tx.delete(noteAdmins).where(eq(noteAdmins.id, target.id))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_ADMIN_REMOVE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: noteId,
        before: { userId },
      },
      tx,
    )
  })
}

export type ListNotesParams = {
  organizationId: string
  q?: string
  status?: NoteStatus | 'all'
  category?: NoteCategory
  teamId?: string
  adminUserId?: string
  credentialId?: string
  locationId?: string
  page?: number
  perPage?: number
}

export type NoteListItem = {
  id: string
  title: string
  description: string | null
  category: string
  status: string
  sensitivityLevel: string | null
  ownerTeam: { id: string; name: string } | null
  rotationPeriodDays: number | null
  credentialCount: number
  locationCount: number
  admins: { id: string; name: string }[]
  createdAt: Date
  updatedAt: Date
}

export async function listNotes(params: ListNotesParams): Promise<{
  notes: NoteListItem[]
  total: number
  page: number
  perPage: number
}> {
  const {
    organizationId, q, status = 'active', category, teamId,
    adminUserId, credentialId, locationId,
  } = params
  const page = params.page ?? 1
  const perPage = Math.min(params.perPage ?? 50, 100)

  const conditions = [eq(notes.organizationId, organizationId)]
  if (status !== 'all') {
    conditions.push(eq(notes.status, status))
  }
  if (category) {
    conditions.push(eq(notes.category, category))
  }
  if (teamId) {
    conditions.push(eq(notes.ownerTeamId, teamId))
  }

  // 関連テーブル・フリーワードによる絞り込みは、それぞれ noteId 集合を求めて積集合を取る
  // （OR 句禁止ルールのため、カラム横断検索も個別クエリ + JS マージで行う）
  const idSets: Set<string>[] = []

  if (adminUserId) {
    const rows = await db
      .select({ noteId: noteAdmins.noteId })
      .from(noteAdmins)
      .where(eq(noteAdmins.userId, adminUserId))
    idSets.push(new Set(rows.map((r) => r.noteId)))
  }
  if (credentialId) {
    const rows = await db
      .select({ noteId: noteCredentials.noteId })
      .from(noteCredentials)
      .where(eq(noteCredentials.credentialId, credentialId))
    idSets.push(new Set(rows.map((r) => r.noteId)))
  }
  if (locationId) {
    const rows = await db
      .select({ noteId: noteLocations.noteId })
      .from(noteLocations)
      .where(eq(noteLocations.locationId, locationId))
    idSets.push(new Set(rows.map((r) => r.noteId)))
  }
  if (q) {
    const pattern = `%${q.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
    const [byTitle, byDescription, byBody] = await Promise.all([
      db.select({ id: notes.id }).from(notes)
        .where(and(eq(notes.organizationId, organizationId), ilike(notes.title, pattern))),
      db.select({ id: notes.id }).from(notes)
        .where(and(eq(notes.organizationId, organizationId), ilike(notes.description, pattern))),
      db.select({ id: notes.id }).from(notes)
        .where(and(eq(notes.organizationId, organizationId), ilike(notes.body, pattern))),
    ])
    idSets.push(new Set([...byTitle, ...byDescription, ...byBody].map((r) => r.id)))
  }

  if (idSets.length > 0) {
    const intersection = idSets.reduce((acc, set) => new Set([...acc].filter((id) => set.has(id))))
    if (intersection.size === 0) {
      return { notes: [], total: 0, page, perPage }
    }
    conditions.push(inArray(notes.id, [...intersection]))
  }

  const whereClause = and(...conditions)

  const [countRows, pageRows] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(notes).where(whereClause),
    db.select().from(notes)
      .where(whereClause)
      .orderBy(sql`${notes.updatedAt} DESC`)
      .limit(perPage)
      .offset((page - 1) * perPage),
  ])

  const total = countRows[0]?.count ?? 0
  const pageIds = pageRows.map((n) => n.id)

  if (pageIds.length === 0) {
    return { notes: [], total, page, perPage }
  }

  const ownerTeamIds = [...new Set(pageRows.map((n) => n.ownerTeamId).filter((id): id is string => id !== null))]

  const [credentialCounts, locationCounts, adminRows, teamRows] = await Promise.all([
    db.select({ noteId: noteCredentials.noteId, count: sql<number>`count(*)::int` })
      .from(noteCredentials)
      .where(inArray(noteCredentials.noteId, pageIds))
      .groupBy(noteCredentials.noteId),
    db.select({ noteId: noteLocations.noteId, count: sql<number>`count(*)::int` })
      .from(noteLocations)
      .where(inArray(noteLocations.noteId, pageIds))
      .groupBy(noteLocations.noteId),
    db.query.noteAdmins.findMany({
      where: inArray(noteAdmins.noteId, pageIds),
      with: { user: { columns: { id: true, name: true } } },
    }),
    ownerTeamIds.length > 0
      ? db.query.teams.findMany({
          columns: { id: true, name: true },
          where: inArray(teams.id, ownerTeamIds),
        })
      : Promise.resolve([]),
  ])

  const teamNameMap = new Map(teamRows.map((t) => [t.id, t.name]))
  const credentialCountMap = new Map(credentialCounts.map((r) => [r.noteId, r.count]))
  const locationCountMap = new Map(locationCounts.map((r) => [r.noteId, r.count]))
  const adminsMap = new Map<string, { id: string; name: string }[]>()
  for (const row of adminRows) {
    const list = adminsMap.get(row.noteId) ?? []
    list.push({ id: row.user.id, name: row.user.name })
    adminsMap.set(row.noteId, list)
  }

  return {
    notes: pageRows.map((n) => ({
      id: n.id,
      title: n.title,
      description: n.description,
      category: n.category,
      status: n.status,
      sensitivityLevel: n.sensitivityLevel,
      ownerTeam: n.ownerTeamId
        ? { id: n.ownerTeamId, name: teamNameMap.get(n.ownerTeamId) ?? '' }
        : null,
      rotationPeriodDays: n.rotationPeriodDays,
      credentialCount: credentialCountMap.get(n.id) ?? 0,
      locationCount: locationCountMap.get(n.id) ?? 0,
      admins: adminsMap.get(n.id) ?? [],
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    })),
    total,
    page,
    perPage,
  }
}

export async function getNoteDetail(noteId: string, organizationId: string) {
  const note = await db.query.notes.findFirst({
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
    with: {
      ownerTeam: { columns: { id: true, name: true } },
      admins: { with: { user: { columns: { id: true, name: true, email: true } } } },
      noteCredentials: {
        with: {
          credential: {
            with: {
              service: { columns: { id: true, name: true } },
              keyType: { columns: { id: true, name: true } },
            },
          },
        },
      },
      noteLocations: { with: { location: true } },
    },
  })

  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  return note
}

// ---------------------------------------------------------------------------
// 実効値（Effective Value）の解決 — docs/spec-note.md §5
// ---------------------------------------------------------------------------

export type EffectiveMetadata = {
  /** 実効機密性。子が設定済みなら子の値、未設定なら所属 active ノートの最大値 */
  sensitivityLevel: NoteSensitivityLevel | null
  /** 機密性の継承元ノート ID（子自身の値の場合は null） */
  sensitivitySourceNoteId: string | null
  /** 実効ローテーション周期。子が設定済みなら子の値、未設定なら所属 active ノートの最小値 */
  rotationPeriodDays: number | null
  /** ローテーション周期の継承元ノート ID（子自身の値の場合は null） */
  rotationSourceNoteId: string | null
  /** 実効管理チーム。子が設定済みなら子のみ、未設定なら所属 active ノートのチーム集合 */
  ownerTeamIds: string[]
  /** 管理チームの継承元ノート ID（子自身の値の場合は空配列） */
  ownerTeamSourceNoteIds: string[]
  /** 通知先管理者（常に和集合: 自身の admins ∪ 所属 active ノートの note_admins） */
  adminUserIds: string[]
  /** 所属している active ノート */
  notes: { id: string; title: string }[]
}

export type ResolveEffectiveMetadataResult = {
  credentials: Map<string, EffectiveMetadata>
  locations: Map<string, EffectiveMetadata>
}

function pickHighestSensitivity(
  candidates: { noteId: string; value: NoteSensitivityLevel }[],
): { value: NoteSensitivityLevel; noteId: string } | null {
  let best: { value: NoteSensitivityLevel; noteId: string } | null = null
  for (const c of candidates) {
    if (!best || SENSITIVITY_RANK[c.value] > SENSITIVITY_RANK[best.value]) {
      best = { value: c.value, noteId: c.noteId }
    }
  }
  return best
}

function pickShortestRotation(
  candidates: { noteId: string; value: number }[],
): { value: number; noteId: string } | null {
  let best: { value: number; noteId: string } | null = null
  for (const c of candidates) {
    if (!best || c.value < best.value) {
      best = { value: c.value, noteId: c.noteId }
    }
  }
  return best
}

/**
 * 複数の Credential / Location の実効メタデータを一括で解決する。
 * N+1 を避けるため、リスク評価バッチや一覧 API からはこの一括版を使うこと。
 */
export async function resolveEffectiveMetadataBulk(
  credentialIds: string[],
  locationIds: string[],
  organizationId: string,
): Promise<ResolveEffectiveMetadataResult> {
  const result: ResolveEffectiveMetadataResult = {
    credentials: new Map(),
    locations: new Map(),
  }
  if (credentialIds.length === 0 && locationIds.length === 0) {
    return result
  }

  // 「Credential または Location が所属するノート」は OR 句禁止ルールに従い個別クエリで取得する
  const [credentialLinks, locationLinks] = await Promise.all([
    credentialIds.length > 0
      ? db.query.noteCredentials.findMany({
          columns: { noteId: true, credentialId: true },
          where: inArray(noteCredentials.credentialId, credentialIds),
        })
      : Promise.resolve([]),
    locationIds.length > 0
      ? db.query.noteLocations.findMany({
          columns: { noteId: true, locationId: true },
          where: inArray(noteLocations.locationId, locationIds),
        })
      : Promise.resolve([]),
  ])

  const noteIds = [...new Set([
    ...credentialLinks.map((l) => l.noteId),
    ...locationLinks.map((l) => l.noteId),
  ])]

  // archived ノートは実効値の解決対象から除外する
  const activeNotes = noteIds.length > 0
    ? await db.query.notes.findMany({
        columns: {
          id: true, title: true, sensitivityLevel: true,
          rotationPeriodDays: true, ownerTeamId: true,
        },
        where: and(
          inArray(notes.id, noteIds),
          eq(notes.organizationId, organizationId),
          eq(notes.status, 'active'),
        ),
      })
    : []
  const activeNoteMap = new Map(activeNotes.map((n) => [n.id, n]))

  const noteAdminRows = activeNotes.length > 0
    ? await db.query.noteAdmins.findMany({
        columns: { noteId: true, userId: true },
        where: inArray(noteAdmins.noteId, activeNotes.map((n) => n.id)),
      })
    : []
  const noteAdminsMap = new Map<string, string[]>()
  for (const row of noteAdminRows) {
    const list = noteAdminsMap.get(row.noteId) ?? []
    list.push(row.userId)
    noteAdminsMap.set(row.noteId, list)
  }

  const [credentialRows, credentialAdminRows, locationAdminRows] = await Promise.all([
    credentialIds.length > 0
      ? db.query.identityCredentials.findMany({
          columns: { id: true, sensitivityLevel: true, rotationPeriodDays: true, ownerTeamId: true },
          where: and(
            inArray(identityCredentials.id, credentialIds),
            eq(identityCredentials.organizationId, organizationId),
          ),
        })
      : Promise.resolve([]),
    credentialIds.length > 0
      ? db.query.credentialAdmins.findMany({
          columns: { credentialId: true, userId: true },
          where: inArray(credentialAdmins.credentialId, credentialIds),
        })
      : Promise.resolve([]),
    locationIds.length > 0
      ? db.query.locationAdmins.findMany({
          columns: { locationId: true, userId: true },
          where: inArray(locationAdmins.locationId, locationIds),
        })
      : Promise.resolve([]),
  ])

  const ownAdminsByCredential = new Map<string, string[]>()
  for (const row of credentialAdminRows) {
    const list = ownAdminsByCredential.get(row.credentialId) ?? []
    list.push(row.userId)
    ownAdminsByCredential.set(row.credentialId, list)
  }
  const ownAdminsByLocation = new Map<string, string[]>()
  for (const row of locationAdminRows) {
    const list = ownAdminsByLocation.get(row.locationId) ?? []
    list.push(row.userId)
    ownAdminsByLocation.set(row.locationId, list)
  }

  const notesByCredential = new Map<string, string[]>()
  for (const link of credentialLinks) {
    if (!activeNoteMap.has(link.noteId)) continue
    const list = notesByCredential.get(link.credentialId) ?? []
    list.push(link.noteId)
    notesByCredential.set(link.credentialId, list)
  }
  const notesByLocation = new Map<string, string[]>()
  for (const link of locationLinks) {
    if (!activeNoteMap.has(link.noteId)) continue
    const list = notesByLocation.get(link.locationId) ?? []
    list.push(link.noteId)
    notesByLocation.set(link.locationId, list)
  }

  const resolve = (
    memberNoteIds: string[],
    self: {
      sensitivityLevel: string | null
      rotationPeriodDays: number | null
      ownerTeamId: string | null
    },
    ownAdminUserIds: string[],
  ): EffectiveMetadata => {
    const memberNotes = memberNoteIds
      .map((id) => activeNoteMap.get(id))
      .filter((n): n is NonNullable<typeof n> => n !== undefined)

    // 機密性: 子優先。未設定なら所属ノートの最大値（fail-safe）
    let sensitivityLevel = (self.sensitivityLevel as NoteSensitivityLevel | null) ?? null
    let sensitivitySourceNoteId: string | null = null
    if (sensitivityLevel === null) {
      const highest = pickHighestSensitivity(
        memberNotes
          .filter((n) => n.sensitivityLevel !== null)
          .map((n) => ({ noteId: n.id, value: n.sensitivityLevel as NoteSensitivityLevel })),
      )
      if (highest) {
        sensitivityLevel = highest.value
        sensitivitySourceNoteId = highest.noteId
      }
    }

    // ローテーション周期: 子優先。未設定なら所属ノートの最小値（fail-safe）
    let rotationPeriodDays = self.rotationPeriodDays
    let rotationSourceNoteId: string | null = null
    if (rotationPeriodDays === null) {
      const shortest = pickShortestRotation(
        memberNotes
          .filter((n) => n.rotationPeriodDays !== null)
          .map((n) => ({ noteId: n.id, value: n.rotationPeriodDays as number })),
      )
      if (shortest) {
        rotationPeriodDays = shortest.value
        rotationSourceNoteId = shortest.noteId
      }
    }

    // 管理チーム: 子優先。未設定なら所属ノートのチーム集合
    let ownerTeamIds: string[]
    let ownerTeamSourceNoteIds: string[]
    if (self.ownerTeamId !== null) {
      ownerTeamIds = [self.ownerTeamId]
      ownerTeamSourceNoteIds = []
    } else {
      const teamsFromNotes = memberNotes.filter((n) => n.ownerTeamId !== null)
      ownerTeamIds = [...new Set(teamsFromNotes.map((n) => n.ownerTeamId as string))]
      ownerTeamSourceNoteIds = teamsFromNotes.map((n) => n.id)
    }

    // 管理者は常に和集合（自身の admins ∪ ノートの admins）
    const adminUserIds = [...new Set([
      ...ownAdminUserIds,
      ...memberNotes.flatMap((n) => noteAdminsMap.get(n.id) ?? []),
    ])]

    return {
      sensitivityLevel,
      sensitivitySourceNoteId,
      rotationPeriodDays,
      rotationSourceNoteId,
      ownerTeamIds,
      ownerTeamSourceNoteIds,
      adminUserIds,
      notes: memberNotes.map((n) => ({ id: n.id, title: n.title })),
    }
  }

  for (const credential of credentialRows) {
    result.credentials.set(credential.id, resolve(
      notesByCredential.get(credential.id) ?? [],
      credential,
      ownAdminsByCredential.get(credential.id) ?? [],
    ))
  }
  // Location 自身は sensitivity / rotation / ownerTeam を持たないため、常にノートからの継承のみ
  for (const locationId of locationIds) {
    result.locations.set(locationId, resolve(
      notesByLocation.get(locationId) ?? [],
      { sensitivityLevel: null, rotationPeriodDays: null, ownerTeamId: null },
      ownAdminsByLocation.get(locationId) ?? [],
    ))
  }

  return result
}

/** 単一の Credential の実効メタデータを解決する */
export async function resolveEffectiveMetadataForCredential(
  credentialId: string,
  organizationId: string,
): Promise<EffectiveMetadata | null> {
  const result = await resolveEffectiveMetadataBulk([credentialId], [], organizationId)
  return result.credentials.get(credentialId) ?? null
}

/** 単一の Location の実効メタデータを解決する */
export async function resolveEffectiveMetadataForLocation(
  locationId: string,
  organizationId: string,
): Promise<EffectiveMetadata | null> {
  const result = await resolveEffectiveMetadataBulk([], [locationId], organizationId)
  return result.locations.get(locationId) ?? null
}
