import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
  tx: {} as Record<string, unknown>,
}))

mocks.tx['insert'] = mocks.insert
mocks.tx['update'] = mocks.update
mocks.tx['delete'] = mocks.deleteFn

vi.mock('../index', () => ({
  db: {
    query: {
      noteTemplates: { findFirst: mocks.findFirst, findMany: mocks.findMany },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mocks.tx),
  },
}))

vi.mock('../schema/note-templates', () => ({ noteTemplates: { id: 'id', organizationId: 'organizationId', name: 'name' } }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import {
  createNoteTemplate,
  updateNoteTemplate,
  deleteNoteTemplate,
} from './note-template-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActorParams = {
  organizationId: 'org-1',
  actor: { actorType: 'user' as const, actorId: 'user-1' },
}

describe('createNoteTemplate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', name: '監査用テンプレ' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('テンプレートを作成して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const result = await createNoteTemplate({
      ...baseActorParams,
      name: '監査用テンプレ',
      body: '## 監査観点\n',
      createdByUserId: 'user-1',
    })

    expect(result).toEqual({ id: 'generated-id', name: '監査用テンプレ' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_TEMPLATE_CREATE,
        resourceType: RESOURCE_TYPES.NOTE_TEMPLATE,
        resourceId: 'generated-id',
      }),
      mocks.tx,
    )
  })

  it('同名テンプレートが存在する場合 DUPLICATE_NAME', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'existing' })

    await expect(createNoteTemplate({
      ...baseActorParams,
      name: '監査用テンプレ',
      body: '',
      createdByUserId: 'user-1',
    })).rejects.toMatchObject({ code: 'DUPLICATE_NAME' })
  })
})

describe('updateNoteTemplate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'tpl-1', name: '改名後' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('テンプレートを更新して audit log を記録する', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ id: 'tpl-1', name: '旧名', body: 'old' })
      .mockResolvedValueOnce(undefined)

    const result = await updateNoteTemplate({
      ...baseActorParams,
      templateId: 'tpl-1',
      updates: { name: '改名後' },
      updatedByUserId: 'user-1',
    })

    expect(result).toEqual({ id: 'tpl-1', name: '改名後' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_TEMPLATE_UPDATE,
        resourceId: 'tpl-1',
        before: { name: '旧名' },
        after: { name: '改名後' },
      }),
      mocks.tx,
    )
  })

  it('組織外のテンプレートは NOT_FOUND', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(updateNoteTemplate({
      ...baseActorParams,
      templateId: 'tpl-x',
      updates: { body: 'new' },
      updatedByUserId: 'user-1',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('deleteNoteTemplate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('テンプレートを削除して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'tpl-1', name: '監査用テンプレ' })

    await deleteNoteTemplate({
      ...baseActorParams,
      templateId: 'tpl-1',
    })

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_TEMPLATE_DELETE,
        resourceId: 'tpl-1',
        before: { name: '監査用テンプレ' },
      }),
      mocks.tx,
    )
  })

  it('組織外のテンプレートは NOT_FOUND', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(deleteNoteTemplate({
      ...baseActorParams,
      templateId: 'tpl-x',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
