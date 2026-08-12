import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { noteTemplates } from '../schema/note-templates'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export class NoteTemplateServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'DUPLICATE_NAME',
  ) {
    super(message)
    this.name = 'NoteTemplateServiceError'
  }
}

type ActorParams = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export async function listNoteTemplates(organizationId: string) {
  return db.query.noteTemplates.findMany({
    where: eq(noteTemplates.organizationId, organizationId),
    orderBy: (noteTemplates, { asc }) => [asc(noteTemplates.name)],
  })
}

export type CreateNoteTemplateParams = {
  organizationId: string
  name: string
  body: string
  createdByUserId: string | null
} & ActorParams

export async function createNoteTemplate(params: CreateNoteTemplateParams) {
  const { organizationId, name, body, createdByUserId, actorType, actorId } = params

  const existing = await db.query.noteTemplates.findFirst({
    columns: { id: true },
    where: and(
      eq(noteTemplates.organizationId, organizationId),
      eq(noteTemplates.name, name),
    ),
  })
  if (existing) {
    throw new NoteTemplateServiceError('同じ名前のテンプレートが既に存在します', 'DUPLICATE_NAME')
  }

  const templateId = createId()

  return db.transaction(async (tx) => {
    const [template] = await tx
      .insert(noteTemplates)
      .values({
        id: templateId,
        organizationId,
        name,
        body,
        createdBy: createdByUserId,
        updatedBy: createdByUserId,
      })
      .returning()

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_TEMPLATE_CREATE,
        resourceType: RESOURCE_TYPES.NOTE_TEMPLATE,
        resourceId: templateId,
        after: { name },
      },
      tx,
    )

    return template!
  })
}

export type UpdateNoteTemplateParams = {
  templateId: string
  organizationId: string
  updates: {
    name?: string
    body?: string
  }
  updatedByUserId: string | null
} & ActorParams

export async function updateNoteTemplate(params: UpdateNoteTemplateParams) {
  const { templateId, organizationId, updates, updatedByUserId, actorType, actorId } = params

  const existing = await db.query.noteTemplates.findFirst({
    where: and(
      eq(noteTemplates.id, templateId),
      eq(noteTemplates.organizationId, organizationId),
    ),
  })
  if (!existing) {
    throw new NoteTemplateServiceError('テンプレートが見つかりません', 'NOT_FOUND')
  }

  if (updates.name && updates.name !== existing.name) {
    const duplicate = await db.query.noteTemplates.findFirst({
      columns: { id: true },
      where: and(
        eq(noteTemplates.organizationId, organizationId),
        eq(noteTemplates.name, updates.name),
      ),
    })
    if (duplicate) {
      throw new NoteTemplateServiceError('同じ名前のテンプレートが既に存在します', 'DUPLICATE_NAME')
    }
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  for (const key of Object.keys(updates) as (keyof typeof updates)[]) {
    if (updates[key] !== undefined) {
      before[key] = existing[key]
      after[key] = updates[key]
    }
  }

  return db.transaction(async (tx) => {
    const [template] = await tx
      .update(noteTemplates)
      .set({
        ...updates,
        updatedBy: updatedByUserId,
        updatedAt: new Date(),
      })
      .where(eq(noteTemplates.id, templateId))
      .returning()

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_TEMPLATE_UPDATE,
        resourceType: RESOURCE_TYPES.NOTE_TEMPLATE,
        resourceId: templateId,
        before,
        after,
      },
      tx,
    )

    return template!
  })
}

export type DeleteNoteTemplateParams = {
  templateId: string
  organizationId: string
} & ActorParams

export async function deleteNoteTemplate(params: DeleteNoteTemplateParams) {
  const { templateId, organizationId, actorType, actorId } = params

  const existing = await db.query.noteTemplates.findFirst({
    where: and(
      eq(noteTemplates.id, templateId),
      eq(noteTemplates.organizationId, organizationId),
    ),
  })
  if (!existing) {
    throw new NoteTemplateServiceError('テンプレートが見つかりません', 'NOT_FOUND')
  }

  await db.transaction(async (tx) => {
    await tx.delete(noteTemplates).where(eq(noteTemplates.id, templateId))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.NOTE_TEMPLATE_DELETE,
        resourceType: RESOURCE_TYPES.NOTE_TEMPLATE,
        resourceId: templateId,
        before: { name: existing.name },
      },
      tx,
    )
  })
}
