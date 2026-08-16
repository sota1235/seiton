import { and, eq, ilike, inArray, sql } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { notes } from '../schema/notes'
import { noteCredentials } from '../schema/note-credentials'
import { noteAdmins } from '../schema/note-admins'
import { identityCredentials } from '../schema/identity-credentials'
import { credentialAdmins } from '../schema/credential-admins'
import { teams } from '../schema/teams'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { userBelongsToOrg, usersBelongToOrg, teamBelongsToOrg } from './tenant-validation'
import { assertNotManagedByIntegration } from './managed-inventory-service'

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

/**
 * ノートの変更操作に対するリソースレベル認可（docs/spec-note.md §4.4）。
 * ロールベースの権限に加え、「そのノートの管理者 or org admin」のみ変更を許可する。
 * 取得したノート行を返すため、呼び出し側で再フェッチする必要はない。
 */
export async function assertNoteManageable(
  noteId: string,
  organizationId: string,
  userId: string | null,
  role: 'admin' | 'member',
) {
  const note = await db.query.notes.findFirst({
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })
  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  if (role === 'admin') return note

  if (userId) {
    const admin = await db.query.noteAdmins.findFirst({
      columns: { id: true },
      where: and(eq(noteAdmins.noteId, noteId), eq(noteAdmins.userId, userId)),
    })
    if (admin) return note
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

/**
 * システムノートに管理 Credential（インテグレーション接続中）のメンバーがいれば、
 * その 1 件目を返す。アーカイブ・削除のロック判定に使う
 * （spec-integration-credential-self-management.md §5.3）
 */
async function findManagedMember(noteId: string): Promise<string | null> {
  const [row] = await db
    .select({ managedIntegrationId: identityCredentials.managedIntegrationId })
    .from(noteCredentials)
    .innerJoin(identityCredentials, eq(noteCredentials.credentialId, identityCredentials.id))
    .where(and(
      eq(noteCredentials.noteId, noteId),
      sql`${identityCredentials.managedIntegrationId} IS NOT NULL`,
    ))
    .limit(1)
  return row?.managedIntegrationId ?? null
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

export type CreateNoteParams = {
  organizationId: string
  title: string
  description?: string | null
  body?: string | null
  category?: NoteCategory
  ownerTeamId?: string | null
  credentialIds?: string[]
  adminUserIds?: string[]
  /** 作成者。自動的にノート管理者に追加される */
  createdByUserId: string
} & ActorParams

export async function createNote(params: CreateNoteParams) {
  const {
    organizationId, title, description, body, category,
    ownerTeamId,
    credentialIds = [], adminUserIds = [],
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
  if (!(await usersBelongToOrg(adminIds, organizationId))) {
    throw new NoteServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  const uniqueCredentialIds = [...new Set(credentialIds)]
  await assertCredentialsBelongToOrg(uniqueCredentialIds, organizationId)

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
        ownerTeamId: ownerTeamId ?? null,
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
        },
      },
      tx,
    )

    // メンバー側にも記録し、Credential の履歴画面から辿れるようにする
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
    ownerTeamId?: string | null
    status?: NoteStatus
  }
} & ActorParams

/** 実効値（通知先の解決）に影響するカラム。note-updated イベントの発行判定に使う */
const EFFECTIVE_VALUE_FIELDS = ['ownerTeamId', 'status'] as const

export async function updateNote(params: UpdateNoteParams) {
  const { noteId, organizationId, requesterUserId, requesterRole, updates, actorType, actorId } = params

  const existing = await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  // システムノートは、管理 Credential のメンバーがいる間はアーカイブできない
  // （タイトル・説明・本文・カテゴリ・管理チームの編集は許可する）
  if (updates.status === 'archived' && typeof existing.systemKey === 'string') {
    const managedIntegrationId = await findManagedMember(noteId)
    await assertNotManagedByIntegration(managedIntegrationId, 'このノートをアーカイブ')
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

  // 実際に値が変わるフィールドだけを抽出する。無変更の保存（編集フォームは
  // 常に全項目を送る）で監査ログや updatedAt が更新されるのを防ぐため
  const changes: Record<string, unknown> = {}
  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  for (const key of Object.keys(updates) as (keyof typeof updates)[]) {
    if (updates[key] !== undefined && updates[key] !== existing[key]) {
      changes[key] = updates[key]
      before[key] = existing[key]
      after[key] = updates[key]
    }
  }

  if (Object.keys(changes).length === 0) {
    return { note: existing, effectiveValueChanged: false }
  }

  const effectiveValueChanged = EFFECTIVE_VALUE_FIELDS.some(
    (field) => changes[field] !== undefined,
  )

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(notes)
      .set({
        ...changes,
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

  // システムノートは、管理 Credential のメンバーがいる間は削除できない
  if (typeof existing.systemKey === 'string') {
    const managedIntegrationId = await findManagedMember(noteId)
    await assertNotManagedByIntegration(managedIntegrationId, 'このノートを削除')
  }

  const memberCredentials = await db.query.noteCredentials.findMany({
    columns: { credentialId: true },
    where: eq(noteCredentials.noteId, noteId),
  })

  await db.transaction(async (tx) => {
    // DB の ON DELETE CASCADE にも任せられるが、監査ログと同一トランザクションで明示的に消す
    await tx.delete(noteCredentials).where(eq(noteCredentials.noteId, noteId))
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
        },
      },
      tx,
    )
  })

  return {
    deletedCredentialIds: memberCredentials.map((m) => m.credentialId),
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

  const note = await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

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

  const note = await assertNoteManageable(noteId, organizationId, requesterUserId, requesterRole)

  const link = await db.query.noteCredentials.findFirst({
    where: and(
      eq(noteCredentials.noteId, noteId),
      eq(noteCredentials.credentialId, credentialId),
    ),
  })
  if (!link) {
    throw new NoteServiceError('このノートに紐付いていません', 'NOT_FOUND')
  }

  // 管理 Credential はシステムノートから除外できない（他ノートからの除外は許可する）
  if (typeof note.systemKey === 'string') {
    const credential = await db.query.identityCredentials.findFirst({
      columns: { managedIntegrationId: true },
      where: eq(identityCredentials.id, credentialId),
    })
    await assertNotManagedByIntegration(
      credential?.managedIntegrationId ?? null,
      'この Credential をノートから除外',
    )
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
  page?: number
  perPage?: number
}

export type NoteListItem = {
  id: string
  title: string
  description: string | null
  category: string
  status: string
  ownerTeam: { id: string; name: string } | null
  credentialCount: number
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
    adminUserId, credentialId,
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

  const [credentialCounts, adminRows, teamRows] = await Promise.all([
    db.select({ noteId: noteCredentials.noteId, count: sql<number>`count(*)::int` })
      .from(noteCredentials)
      .where(inArray(noteCredentials.noteId, pageIds))
      .groupBy(noteCredentials.noteId),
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
      ownerTeam: n.ownerTeamId
        ? { id: n.ownerTeamId, name: teamNameMap.get(n.ownerTeamId) ?? '' }
        : null,
      credentialCount: credentialCountMap.get(n.id) ?? 0,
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
              // Location 設置数（未登録の可視化）用
              nhiLinks: { columns: { id: true } },
              // 接続中インテグレーションの管理 Credential か（バッジ表示・除外不可の判定用）
              managedIntegration: { columns: { id: true, displayName: true } },
            },
          },
        },
      },
    },
  })

  if (!note) {
    throw new NoteServiceError('ノートが見つかりません', 'NOT_FOUND')
  }

  return note
}

// ---------------------------------------------------------------------------
// 実効値（Effective Value）の解決 — docs/spec-note.md §5
// ノートは通知先（管理チーム・管理者）のみを補完する
// ---------------------------------------------------------------------------

export type EffectiveMetadata = {
  /** 実効管理チーム。子が設定済みなら子のみ、未設定なら所属 active ノートのチーム集合 */
  ownerTeamIds: string[]
  /** 管理チームの継承元ノート ID（子自身の値の場合は空配列） */
  ownerTeamSourceNoteIds: string[]
  /** 通知先管理者（常に和集合: 自身の credential_admins ∪ 所属 active ノートの note_admins） */
  adminUserIds: string[]
  /** 所属している active ノート */
  notes: { id: string; title: string }[]
}

export type ResolveEffectiveMetadataResult = {
  credentials: Map<string, EffectiveMetadata>
}

/**
 * 複数の Credential の実効メタデータ（通知先）を一括で解決する。
 * N+1 を避けるため、リスク評価バッチや一覧 API からはこの一括版を使うこと。
 */
export async function resolveEffectiveMetadataBulk(
  credentialIds: string[],
  organizationId: string,
): Promise<ResolveEffectiveMetadataResult> {
  const result: ResolveEffectiveMetadataResult = {
    credentials: new Map(),
  }
  if (credentialIds.length === 0) {
    return result
  }

  const credentialLinks = await db.query.noteCredentials.findMany({
    columns: { noteId: true, credentialId: true },
    where: inArray(noteCredentials.credentialId, credentialIds),
  })

  const noteIds = [...new Set(credentialLinks.map((l) => l.noteId))]

  // archived ノートは実効値の解決対象から除外する
  const activeNotes = noteIds.length > 0
    ? await db.query.notes.findMany({
        columns: { id: true, title: true, ownerTeamId: true },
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

  const [credentialRows, credentialAdminRows] = await Promise.all([
    db.query.identityCredentials.findMany({
      columns: { id: true, ownerTeamId: true },
      where: and(
        inArray(identityCredentials.id, credentialIds),
        eq(identityCredentials.organizationId, organizationId),
      ),
    }),
    db.query.credentialAdmins.findMany({
      columns: { credentialId: true, userId: true },
      where: inArray(credentialAdmins.credentialId, credentialIds),
    }),
  ])

  const ownAdminsByCredential = new Map<string, string[]>()
  for (const row of credentialAdminRows) {
    const list = ownAdminsByCredential.get(row.credentialId) ?? []
    list.push(row.userId)
    ownAdminsByCredential.set(row.credentialId, list)
  }

  const notesByCredential = new Map<string, string[]>()
  for (const link of credentialLinks) {
    if (!activeNoteMap.has(link.noteId)) continue
    const list = notesByCredential.get(link.credentialId) ?? []
    list.push(link.noteId)
    notesByCredential.set(link.credentialId, list)
  }

  for (const credential of credentialRows) {
    const memberNotes = (notesByCredential.get(credential.id) ?? [])
      .map((id) => activeNoteMap.get(id))
      .filter((n): n is NonNullable<typeof n> => n !== undefined)

    // 管理チーム: 子優先。未設定なら所属ノートのチーム集合
    let ownerTeamIds: string[]
    let ownerTeamSourceNoteIds: string[]
    if (credential.ownerTeamId !== null) {
      ownerTeamIds = [credential.ownerTeamId]
      ownerTeamSourceNoteIds = []
    } else {
      const teamsFromNotes = memberNotes.filter((n) => n.ownerTeamId !== null)
      ownerTeamIds = [...new Set(teamsFromNotes.map((n) => n.ownerTeamId as string))]
      ownerTeamSourceNoteIds = teamsFromNotes.map((n) => n.id)
    }

    // 管理者は常に和集合（自身の admins ∪ ノートの admins）
    const adminUserIds = [...new Set([
      ...(ownAdminsByCredential.get(credential.id) ?? []),
      ...memberNotes.flatMap((n) => noteAdminsMap.get(n.id) ?? []),
    ])]

    result.credentials.set(credential.id, {
      ownerTeamIds,
      ownerTeamSourceNoteIds,
      adminUserIds,
      notes: memberNotes.map((n) => ({ id: n.id, title: n.title })),
    })
  }

  return result
}

/** 単一の Credential の実効メタデータを解決する */
export async function resolveEffectiveMetadataForCredential(
  credentialId: string,
  organizationId: string,
): Promise<EffectiveMetadata | null> {
  const result = await resolveEffectiveMetadataBulk([credentialId], organizationId)
  return result.credentials.get(credentialId) ?? null
}
