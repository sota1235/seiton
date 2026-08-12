import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  notesFindFirst: vi.fn(),
  notesFindMany: vi.fn(),
  noteAdminsFindFirst: vi.fn(),
  noteAdminsFindMany: vi.fn(),
  noteCredentialsFindFirst: vi.fn(),
  noteCredentialsFindMany: vi.fn(),
  noteLocationsFindFirst: vi.fn(),
  noteLocationsFindMany: vi.fn(),
  identityCredentialsFindMany: vi.fn(),
  identityLocationsFindMany: vi.fn(),
  credentialAdminsFindMany: vi.fn(),
  locationAdminsFindMany: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  select: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
  transactionStarted: vi.fn(),
  tx: {} as Record<string, unknown>,
  userBelongsToOrg: vi.fn().mockResolvedValue(true),
  teamBelongsToOrg: vi.fn().mockResolvedValue(true),
}))

mocks.tx['insert'] = mocks.insert
mocks.tx['update'] = mocks.update
mocks.tx['delete'] = mocks.deleteFn

vi.mock('../index', () => ({
  db: {
    query: {
      notes: { findFirst: mocks.notesFindFirst, findMany: mocks.notesFindMany },
      noteAdmins: { findFirst: mocks.noteAdminsFindFirst, findMany: mocks.noteAdminsFindMany },
      noteCredentials: { findFirst: mocks.noteCredentialsFindFirst, findMany: mocks.noteCredentialsFindMany },
      noteLocations: { findFirst: mocks.noteLocationsFindFirst, findMany: mocks.noteLocationsFindMany },
      identityCredentials: { findMany: mocks.identityCredentialsFindMany },
      identityLocations: { findMany: mocks.identityLocationsFindMany },
      credentialAdmins: { findMany: mocks.credentialAdminsFindMany },
      locationAdmins: { findMany: mocks.locationAdminsFindMany },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    select: mocks.select,
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      mocks.transactionStarted()
      return fn(mocks.tx)
    },
  },
}))

vi.mock('../schema/notes', () => ({ notes: { id: 'notes.id', organizationId: 'notes.organizationId', title: 'notes.title', status: 'notes.status', updatedAt: 'notes.updatedAt', description: 'notes.description', body: 'notes.body', category: 'notes.category', ownerTeamId: 'notes.ownerTeamId' } }))
vi.mock('../schema/note-credentials', () => ({ noteCredentials: { noteId: 'noteCredentials.noteId', credentialId: 'noteCredentials.credentialId', id: 'noteCredentials.id' } }))
vi.mock('../schema/note-locations', () => ({ noteLocations: { noteId: 'noteLocations.noteId', locationId: 'noteLocations.locationId', id: 'noteLocations.id' } }))
vi.mock('../schema/note-admins', () => ({ noteAdmins: { noteId: 'noteAdmins.noteId', userId: 'noteAdmins.userId', id: 'noteAdmins.id' } }))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: { id: 'identityCredentials.id', organizationId: 'identityCredentials.organizationId' } }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: { id: 'identityLocations.id', organizationId: 'identityLocations.organizationId' } }))
vi.mock('../schema/credential-admins', () => ({ credentialAdmins: { credentialId: 'credentialAdmins.credentialId', userId: 'credentialAdmins.userId' } }))
vi.mock('../schema/location-admins', () => ({ locationAdmins: { locationId: 'locationAdmins.locationId', userId: 'locationAdmins.userId' } }))
vi.mock('../schema/teams', () => ({ teams: { id: 'teams.id', name: 'teams.name' } }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))
vi.mock('./tenant-validation', () => ({
  userBelongsToOrg: mocks.userBelongsToOrg,
  teamBelongsToOrg: mocks.teamBelongsToOrg,
}))

import {
  assertNoteManageable,
  createNote,
  updateNote,
  addNoteCredentials,
  removeNoteAdmin,
  resolveEffectiveMetadataBulk,
} from './note-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActorParams = {
  organizationId: 'org-1',
  actorType: 'user' as const,
  actorId: 'user-1',
}

function setupInsertReturning(rows: unknown[]) {
  const returningMock = vi.fn().mockResolvedValue(rows)
  mocks.insertValues.mockReturnValue({ returning: returningMock })
  // values() が returning なしで await される場合にも対応する（メンバー一括 INSERT）
  mocks.insertValues.mockImplementation(() => {
    const p = Promise.resolve(rows) as Promise<unknown> & { returning: typeof returningMock }
    p.returning = returningMock
    return p
  })
  mocks.insert.mockReturnValue({ values: mocks.insertValues })
}

describe('assertNoteManageable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('org admin はノート管理者でなくても許可される', async () => {
    mocks.notesFindFirst.mockResolvedValue({ id: 'note-1' })

    await expect(
      assertNoteManageable('note-1', 'org-1', 'user-1', 'admin'),
    ).resolves.toBeUndefined()
    expect(mocks.noteAdminsFindFirst).not.toHaveBeenCalled()
  })

  it('ノート管理者の member は許可される', async () => {
    mocks.notesFindFirst.mockResolvedValue({ id: 'note-1' })
    mocks.noteAdminsFindFirst.mockResolvedValue({ id: 'admin-1' })

    await expect(
      assertNoteManageable('note-1', 'org-1', 'user-1', 'member'),
    ).resolves.toBeUndefined()
  })

  it('ノート管理者でない member は FORBIDDEN', async () => {
    mocks.notesFindFirst.mockResolvedValue({ id: 'note-1' })
    mocks.noteAdminsFindFirst.mockResolvedValue(undefined)

    await expect(
      assertNoteManageable('note-1', 'org-1', 'user-1', 'member'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('ノートが組織に存在しない場合 NOT_FOUND', async () => {
    mocks.notesFindFirst.mockResolvedValue(undefined)

    await expect(
      assertNoteManageable('note-x', 'org-1', 'user-1', 'admin'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('createNote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userBelongsToOrg.mockResolvedValue(true)
    mocks.teamBelongsToOrg.mockResolvedValue(true)
    setupInsertReturning([{ id: 'generated-id', title: '決済基盤', organizationId: 'org-1' }])
  })

  it('ノートを作成し、作成者を管理者に追加して audit log を記録する', async () => {
    mocks.notesFindFirst.mockResolvedValue(undefined)
    mocks.identityCredentialsFindMany.mockResolvedValue([{ id: 'cred-1' }])

    const result = await createNote({
      ...baseActorParams,
      title: '決済基盤',
      createdByUserId: 'user-1',
      credentialIds: ['cred-1'],
    })

    expect(result).toEqual({ id: 'generated-id', title: '決済基盤', organizationId: 'org-1' })
    expect(mocks.transactionStarted).toHaveBeenCalledTimes(1)
    // notes + note_admins + note_credentials の 3 回 INSERT
    expect(mocks.insert).toHaveBeenCalledTimes(3)
    // ノート側 NOTE_CREATE + メンバー側 NOTE_CREDENTIAL_ADD
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_CREATE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: 'generated-id',
        after: expect.objectContaining({ adminUserIds: ['user-1'], credentialIds: ['cred-1'] }),
      }),
      mocks.tx,
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'cred-1',
      }),
      mocks.tx,
    )
  })

  it('active な同名ノートが存在する場合 DUPLICATE_TITLE', async () => {
    mocks.notesFindFirst.mockResolvedValue({ id: 'existing-note' })

    await expect(createNote({
      ...baseActorParams,
      title: '決済基盤',
      createdByUserId: 'user-1',
    })).rejects.toMatchObject({ code: 'DUPLICATE_TITLE' })
  })

  it('他組織の Credential が混ざっている場合 NOT_FOUND', async () => {
    mocks.notesFindFirst.mockResolvedValue(undefined)
    // 2 件指定して 1 件しか組織内に見つからない
    mocks.identityCredentialsFindMany.mockResolvedValue([{ id: 'cred-1' }])

    await expect(createNote({
      ...baseActorParams,
      title: '決済基盤',
      createdByUserId: 'user-1',
      credentialIds: ['cred-1', 'cred-other-org'],
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(mocks.transactionStarted).not.toHaveBeenCalled()
  })

  it('他組織のユーザーを管理者に指定した場合 NOT_FOUND', async () => {
    mocks.notesFindFirst.mockResolvedValue(undefined)
    mocks.userBelongsToOrg.mockImplementation(async (userId: string) => userId === 'user-1')

    await expect(createNote({
      ...baseActorParams,
      title: '決済基盤',
      createdByUserId: 'user-1',
      adminUserIds: ['user-other-org'],
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('updateNote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.teamBelongsToOrg.mockResolvedValue(true)
    const returningMock = vi.fn().mockResolvedValue([{ id: 'note-1', title: '決済基盤' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  const existingNote = {
    id: 'note-1',
    organizationId: 'org-1',
    title: '決済基盤',
    description: null,
    body: null,
    category: 'system',
    sensitivityLevel: 'high',
    ownerTeamId: null,
    rotationPeriodDays: 90,
    referenceUrl: null,
    status: 'active',
  }

  it('実効値に影響するフィールドの変更で effectiveValueChanged が true になる', async () => {
    // assertNoteManageable 用 + 本体取得用
    mocks.notesFindFirst
      .mockResolvedValueOnce({ id: 'note-1' })
      .mockResolvedValueOnce(existingNote)

    const result = await updateNote({
      ...baseActorParams,
      noteId: 'note-1',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
      updates: { sensitivityLevel: 'critical' },
    })

    expect(result.effectiveValueChanged).toBe(true)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_UPDATE,
        resourceId: 'note-1',
        before: { sensitivityLevel: 'high' },
        after: { sensitivityLevel: 'critical' },
      }),
      mocks.tx,
    )
  })

  it('実効値に影響しないフィールドのみの変更では effectiveValueChanged が false', async () => {
    mocks.notesFindFirst
      .mockResolvedValueOnce({ id: 'note-1' })
      .mockResolvedValueOnce(existingNote)

    const result = await updateNote({
      ...baseActorParams,
      noteId: 'note-1',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
      updates: { body: '更新されたメモ' },
    })

    expect(result.effectiveValueChanged).toBe(false)
  })

  it('アーカイブ解除時に active な同名ノートが存在する場合 DUPLICATE_TITLE', async () => {
    mocks.notesFindFirst
      .mockResolvedValueOnce({ id: 'note-1' })
      .mockResolvedValueOnce({ ...existingNote, status: 'archived' })
      // findActiveTitleConflict: 別 ID の active な同名ノート
      .mockResolvedValueOnce({ id: 'other-note' })

    await expect(updateNote({
      ...baseActorParams,
      noteId: 'note-1',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
      updates: { status: 'active' },
    })).rejects.toMatchObject({ code: 'DUPLICATE_TITLE' })
  })

  it('ノート管理者でない member は FORBIDDEN', async () => {
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1' })
    mocks.noteAdminsFindFirst.mockResolvedValue(undefined)

    await expect(updateNote({
      ...baseActorParams,
      noteId: 'note-1',
      requesterUserId: 'user-2',
      requesterRole: 'member',
      updates: { title: '新タイトル' },
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('addNoteCredentials', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupInsertReturning([])
  })

  it('既に所属している Credential はスキップして冪等に追加する', async () => {
    mocks.notesFindFirst
      .mockResolvedValueOnce({ id: 'note-1' }) // assertNoteManageable
      .mockResolvedValueOnce({ id: 'note-1', title: '決済基盤' })
    mocks.identityCredentialsFindMany.mockResolvedValue([{ id: 'cred-1' }, { id: 'cred-2' }])
    mocks.noteCredentialsFindMany.mockResolvedValue([{ credentialId: 'cred-1' }])

    const result = await addNoteCredentials({
      ...baseActorParams,
      noteId: 'note-1',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
      credentialIds: ['cred-1', 'cred-2'],
    })

    expect(result).toEqual({ added: 1, skipped: 1, addedCredentialIds: ['cred-2'] })
    // ノート側 1 件 + メンバー側 1 件（cred-2 のみ）
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(2)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'cred-2',
      }),
      mocks.tx,
    )
  })

  it('全件既存の場合は INSERT せず added: 0 を返す', async () => {
    mocks.notesFindFirst
      .mockResolvedValueOnce({ id: 'note-1' })
      .mockResolvedValueOnce({ id: 'note-1', title: '決済基盤' })
    mocks.identityCredentialsFindMany.mockResolvedValue([{ id: 'cred-1' }])
    mocks.noteCredentialsFindMany.mockResolvedValue([{ credentialId: 'cred-1' }])

    const result = await addNoteCredentials({
      ...baseActorParams,
      noteId: 'note-1',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
      credentialIds: ['cred-1'],
    })

    expect(result.added).toBe(0)
    expect(mocks.transactionStarted).not.toHaveBeenCalled()
  })
})

describe('removeNoteAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('最後の 1 人の管理者は削除できない（LAST_ADMIN）', async () => {
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1' })
    mocks.noteAdminsFindMany.mockResolvedValue([{ id: 'admin-1', userId: 'user-1' }])

    await expect(removeNoteAdmin({
      ...baseActorParams,
      noteId: 'note-1',
      userId: 'user-1',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
    })).rejects.toMatchObject({ code: 'LAST_ADMIN' })
  })

  it('管理者が複数いる場合は削除できる', async () => {
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1' })
    mocks.noteAdminsFindMany.mockResolvedValue([
      { id: 'admin-1', userId: 'user-1' },
      { id: 'admin-2', userId: 'user-2' },
    ])
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })

    await removeNoteAdmin({
      ...baseActorParams,
      noteId: 'note-1',
      userId: 'user-2',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
    })

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_ADMIN_REMOVE,
        resourceId: 'note-1',
        before: { userId: 'user-2' },
      }),
      mocks.tx,
    )
  })

  it('管理者でないユーザーを指定した場合 NOT_FOUND', async () => {
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1' })
    mocks.noteAdminsFindMany.mockResolvedValue([{ id: 'admin-1', userId: 'user-1' }])

    await expect(removeNoteAdmin({
      ...baseActorParams,
      noteId: 'note-1',
      userId: 'user-x',
      requesterUserId: 'user-1',
      requesterRole: 'admin',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('resolveEffectiveMetadataBulk', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.noteCredentialsFindMany.mockResolvedValue([])
    mocks.noteLocationsFindMany.mockResolvedValue([])
    mocks.notesFindMany.mockResolvedValue([])
    mocks.noteAdminsFindMany.mockResolvedValue([])
    mocks.identityCredentialsFindMany.mockResolvedValue([])
    mocks.credentialAdminsFindMany.mockResolvedValue([])
    mocks.locationAdminsFindMany.mockResolvedValue([])
  })

  it('子が明示的に設定した値はノートの値より優先される（緩い値でも勝つ）', async () => {
    mocks.noteCredentialsFindMany.mockResolvedValue([{ noteId: 'note-1', credentialId: 'cred-1' }])
    mocks.notesFindMany.mockResolvedValue([
      { id: 'note-1', title: '決済基盤', sensitivityLevel: 'critical', rotationPeriodDays: 30, ownerTeamId: 'team-n' },
    ])
    mocks.identityCredentialsFindMany.mockResolvedValue([
      { id: 'cred-1', sensitivityLevel: 'low', rotationPeriodDays: 180, ownerTeamId: 'team-c' },
    ])

    const result = await resolveEffectiveMetadataBulk(['cred-1'], [], 'org-1')
    const meta = result.credentials.get('cred-1')!

    expect(meta.sensitivityLevel).toBe('low')
    expect(meta.sensitivitySourceNoteId).toBeNull()
    expect(meta.rotationPeriodDays).toBe(180)
    expect(meta.rotationSourceNoteId).toBeNull()
    expect(meta.ownerTeamIds).toEqual(['team-c'])
  })

  it('子が未設定の場合、複数ノートの最大機密性・最短ローテ周期にフォールバックする', async () => {
    mocks.noteCredentialsFindMany.mockResolvedValue([
      { noteId: 'note-1', credentialId: 'cred-1' },
      { noteId: 'note-2', credentialId: 'cred-1' },
    ])
    mocks.notesFindMany.mockResolvedValue([
      { id: 'note-1', title: 'A', sensitivityLevel: 'medium', rotationPeriodDays: 90, ownerTeamId: 'team-a' },
      { id: 'note-2', title: 'B', sensitivityLevel: 'critical', rotationPeriodDays: 30, ownerTeamId: 'team-b' },
    ])
    mocks.identityCredentialsFindMany.mockResolvedValue([
      { id: 'cred-1', sensitivityLevel: null, rotationPeriodDays: null, ownerTeamId: null },
    ])

    const result = await resolveEffectiveMetadataBulk(['cred-1'], [], 'org-1')
    const meta = result.credentials.get('cred-1')!

    expect(meta.sensitivityLevel).toBe('critical')
    expect(meta.sensitivitySourceNoteId).toBe('note-2')
    expect(meta.rotationPeriodDays).toBe(30)
    expect(meta.rotationSourceNoteId).toBe('note-2')
    expect(meta.ownerTeamIds).toEqual(expect.arrayContaining(['team-a', 'team-b']))
  })

  it('管理者は常に和集合（自身の admins ∪ ノートの note_admins）', async () => {
    mocks.noteCredentialsFindMany.mockResolvedValue([{ noteId: 'note-1', credentialId: 'cred-1' }])
    mocks.notesFindMany.mockResolvedValue([
      { id: 'note-1', title: 'A', sensitivityLevel: null, rotationPeriodDays: null, ownerTeamId: null },
    ])
    mocks.noteAdminsFindMany.mockResolvedValue([
      { noteId: 'note-1', userId: 'user-note-admin' },
    ])
    mocks.identityCredentialsFindMany.mockResolvedValue([
      { id: 'cred-1', sensitivityLevel: 'high', rotationPeriodDays: 90, ownerTeamId: null },
    ])
    mocks.credentialAdminsFindMany.mockResolvedValue([
      { credentialId: 'cred-1', userId: 'user-own-admin' },
    ])

    const result = await resolveEffectiveMetadataBulk(['cred-1'], [], 'org-1')
    const meta = result.credentials.get('cred-1')!

    expect(meta.adminUserIds).toEqual(expect.arrayContaining(['user-own-admin', 'user-note-admin']))
    expect(meta.adminUserIds).toHaveLength(2)
  })

  it('active でないノートへのリンクは無視される', async () => {
    mocks.noteCredentialsFindMany.mockResolvedValue([
      { noteId: 'note-archived', credentialId: 'cred-1' },
    ])
    // notes.findMany は status = 'active' で絞るため archived ノートは返らない
    mocks.notesFindMany.mockResolvedValue([])
    mocks.identityCredentialsFindMany.mockResolvedValue([
      { id: 'cred-1', sensitivityLevel: null, rotationPeriodDays: null, ownerTeamId: null },
    ])

    const result = await resolveEffectiveMetadataBulk(['cred-1'], [], 'org-1')
    const meta = result.credentials.get('cred-1')!

    expect(meta.sensitivityLevel).toBeNull()
    expect(meta.notes).toEqual([])
  })

  it('Location は自身の値を持たないため常にノートから継承する', async () => {
    mocks.noteLocationsFindMany.mockResolvedValue([{ noteId: 'note-1', locationId: 'loc-1' }])
    mocks.notesFindMany.mockResolvedValue([
      { id: 'note-1', title: 'A', sensitivityLevel: 'high', rotationPeriodDays: 60, ownerTeamId: 'team-a' },
    ])
    mocks.noteAdminsFindMany.mockResolvedValue([{ noteId: 'note-1', userId: 'user-note-admin' }])
    mocks.locationAdminsFindMany.mockResolvedValue([{ locationId: 'loc-1', userId: 'user-loc-admin' }])

    const result = await resolveEffectiveMetadataBulk([], ['loc-1'], 'org-1')
    const meta = result.locations.get('loc-1')!

    expect(meta.sensitivityLevel).toBe('high')
    expect(meta.sensitivitySourceNoteId).toBe('note-1')
    expect(meta.rotationPeriodDays).toBe(60)
    expect(meta.ownerTeamIds).toEqual(['team-a'])
    expect(meta.adminUserIds).toEqual(expect.arrayContaining(['user-loc-admin', 'user-note-admin']))
  })
})
