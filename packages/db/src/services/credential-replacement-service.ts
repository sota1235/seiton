import { and, eq, inArray, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import type { HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { credentialAdmins } from '../schema/credential-admins'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { nhiLinks } from '../schema/nhi-links'
import { noteAdmins } from '../schema/note-admins'
import { noteCredentials } from '../schema/note-credentials'
import { notes } from '../schema/notes'
import { teams } from '../schema/teams'
import { users } from '../schema/users'
import { CredentialServiceError, insertCredentialAdminsInTx, insertCredentialInTx } from './credential-service'
import { isUniqueViolation } from './db-errors'
import { assertNotManagedByIntegration } from './managed-inventory-service'

/**
 * キーの入れ替え（docs/adr/033-credential-replacement.md）。
 * 古いキーの Location・管理者などを新しいキーに引き継ぎ、入れ替え元を記録する。
 * 確認画面（getReplacementPreview）と実行（replaceCredential）は、同じ関数で引き継ぐものを集める
 */

type Credential = typeof identityCredentials.$inferSelect
type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]
type Executor = typeof db | Tx

/** 引き継ぐ項目。false の項目は新しいキーの値を変えない */
export type ReplacementInherit = {
  locations: boolean
  /** 管理者とオーナーチーム */
  owners: boolean
  purpose: boolean
  /** 機密レベルとローテーション間隔 */
  sensitivity: boolean
  notes: boolean
}

export type ReplacementRequester = { userId: string; role: 'admin' | 'member' }

type Change<T> = { before: T | null; after: T | null }

export type ReplacementPreview = {
  locationCount: number
  adminNames: string[]
  ownerTeamName: Change<string>
  purpose: Change<string>
  sensitivityLevel: Change<string>
  rotationPeriodDays: Change<number>
  noteTitles: string[]
  /** 変更する権限がなく、引き継げないノートの数 */
  skippedNoteCount: number
}

const ownedCredential = (credentialId: string, organizationId: string) =>
  and(eq(identityCredentials.id, credentialId), eq(identityCredentials.organizationId, organizationId))

const replacedBy = (credentialId: string, organizationId: string) =>
  and(
    eq(identityCredentials.replacesCredentialId, credentialId),
    eq(identityCredentials.organizationId, organizationId),
  )

async function isReplaced(executor: Executor, credential: Credential): Promise<boolean> {
  const rows = await executor
    .select({ id: identityCredentials.id })
    .from(identityCredentials)
    .where(replacedBy(credential.id, credential.organizationId))
    .limit(1)
  return rows.length > 0
}

/** 古いキーが、これから入れ替えられる状態か */
async function assertReplaceable(executor: Executor, old: Credential) {
  await assertNotManagedByIntegration(old.managedIntegrationId, 'この Credential の情報を引き継ぎ')
  if (old.status !== 'active') {
    throw new CredentialServiceError(
      'アーカイブ済みの Credential は引き継げません。先に復元してください',
      'ARCHIVED',
    )
  }
  if (await isReplaced(executor, old)) {
    throw new CredentialServiceError('この Credential は、すでに新しいキーに引き継いでいます', 'ALREADY_REPLACED')
  }
}

/**
 * 選ばれた Credential を新しいキーにできるか。
 * すでに入れ替え元か入れ替え先になっているものを除くので、入れ替えの記録が循環することもない
 */
async function assertUsableAsSuccessor(executor: Executor, old: Credential, successor: Credential) {
  const isInvalid =
    successor.id === old.id ||
    successor.status !== 'active' ||
    successor.managedIntegrationId !== null ||
    successor.serviceId !== old.serviceId ||
    successor.keyTypeId !== old.keyTypeId ||
    successor.replacesCredentialId !== null ||
    (await isReplaced(executor, successor))
  if (isInvalid) {
    throw new CredentialServiceError(
      'この Credential は新しいキーに選べません。同じサービス・キータイプの稼働中で、ほかのキーと入れ替えていないものを選んでください',
      'INVALID_SUCCESSOR',
    )
  }
}

/** 古いキーから引き継げるものを集める */
async function collectInheritable(executor: Executor, old: Credential, requester: ReplacementRequester) {
  const { organizationId } = old
  const [locationRows, adminRows, teamRows, noteRows, manageableRows] = await Promise.all([
    // アーカイブ済みの設置先は過去の記録なので付けない。seiton 自身が管理する設置先は人が紐付けできない
    executor
      .select({ id: identityLocations.id })
      .from(nhiLinks)
      .innerJoin(identityLocations, eq(nhiLinks.locationId, identityLocations.id))
      .where(
        and(
          eq(nhiLinks.credentialId, old.id),
          eq(identityLocations.organizationId, organizationId),
          isNull(identityLocations.archivedAt),
          isNull(identityLocations.managedIntegrationId),
        ),
      ),
    executor
      .select({ id: users.id, name: users.name })
      .from(credentialAdmins)
      .innerJoin(users, eq(credentialAdmins.userId, users.id))
      .where(
        and(
          eq(credentialAdmins.credentialId, old.id),
          eq(users.organizationId, organizationId),
          isNull(users.removedAt),
        ),
      ),
    old.ownerTeamId
      ? executor
          .select({ id: teams.id, name: teams.name })
          .from(teams)
          .where(and(eq(teams.id, old.ownerTeamId), eq(teams.organizationId, organizationId)))
      : [],
    executor
      .select({ id: notes.id, title: notes.title })
      .from(noteCredentials)
      .innerJoin(notes, eq(noteCredentials.noteId, notes.id))
      .where(
        and(
          eq(noteCredentials.credentialId, old.id),
          eq(notes.organizationId, organizationId),
          eq(notes.status, 'active'),
        ),
      ),
    executor.select({ id: noteAdmins.noteId }).from(noteAdmins).where(eq(noteAdmins.userId, requester.userId)),
  ])

  // ノートを変更できるのは、そのノートの管理者か admin だけ（note-service.ts の assertNoteManageable と同じ）
  const manageable = new Set(manageableRows.map((row) => row.id))
  const usableNotes = requester.role === 'admin' ? noteRows : noteRows.filter((note) => manageable.has(note.id))

  return {
    locationIds: locationRows.map((row) => row.id),
    admins: adminRows,
    ownerTeam: teamRows[0] ?? null,
    notes: usableNotes,
    skippedNoteCount: noteRows.length - usableNotes.length,
  }
}

export type GetReplacementPreviewParams = {
  organizationId: string
  credentialId: string
  /** 省略すると、新しく登録するキーに引き継ぐ場合の内容を返す */
  successorId?: string
  requester: ReplacementRequester
}

/** 引き継ぐ内容の確認に使う。何も変更しない */
export async function getReplacementPreview(params: GetReplacementPreviewParams): Promise<ReplacementPreview> {
  const { organizationId, credentialId, successorId, requester } = params
  const [old, successor] = await Promise.all([
    findCredential(db, credentialId, organizationId),
    successorId ? findCredential(db, successorId, organizationId) : null,
  ])
  await assertReplaceable(db, old)
  if (successor) await assertUsableAsSuccessor(db, old, successor)

  const inheritable = await collectInheritable(db, old, requester)
  const currentTeam = successor?.ownerTeamId
    ? await db.query.teams.findFirst({
        columns: { name: true },
        where: and(eq(teams.id, successor.ownerTeamId), eq(teams.organizationId, organizationId)),
      })
    : null

  return {
    locationCount: inheritable.locationIds.length,
    adminNames: inheritable.admins.map((admin) => admin.name),
    ownerTeamName: { before: currentTeam?.name ?? null, after: inheritable.ownerTeam?.name ?? null },
    purpose: { before: successor?.purpose ?? null, after: old.purpose },
    sensitivityLevel: { before: successor?.sensitivityLevel ?? null, after: old.sensitivityLevel },
    rotationPeriodDays: { before: successor?.rotationPeriodDays ?? null, after: old.rotationPeriodDays },
    noteTitles: inheritable.notes.map((note) => note.title),
    skippedNoteCount: inheritable.skippedNoteCount,
  }
}

async function findCredential(executor: Executor, credentialId: string, organizationId: string) {
  const [credential] = await executor
    .select()
    .from(identityCredentials)
    .where(ownedCredential(credentialId, organizationId))
  if (!credential) throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  return credential
}

export type ReplaceCredentialParams = {
  actor: HumanActor
  organizationId: string
  /** 古いキー */
  credentialId: string
  /** 新しいキー。登録済みのものを選ぶか、引き継ぎと同時に登録する */
  successor: { id: string } | { name?: string; identifierHint?: string }
  inherit: ReplacementInherit
  /** 古いキーを廃止予定にするか */
  planRevoke: boolean
  requester: ReplacementRequester
}

/**
 * 古いキーの情報を新しいキーに引き継ぎ、入れ替え元を記録する。
 * 古いキーの紐付けは残す（切り替え中は両方が使われるため）
 */
export async function replaceCredential(params: ReplaceCredentialParams): Promise<{ successorId: string }> {
  const { actor, organizationId, credentialId, inherit, requester } = params
  try {
    return await db.transaction(async (tx) => {
      // 同時に別の操作で入れ替え・アーカイブされないよう、確かめる前に両方の行をロックする
      const existingId = 'id' in params.successor ? params.successor.id : null
      const locked = await tx
        .select()
        .from(identityCredentials)
        .where(
          and(
            eq(identityCredentials.organizationId, organizationId),
            inArray(identityCredentials.id, existingId ? [credentialId, existingId] : [credentialId]),
          ),
        )
        .orderBy(identityCredentials.id)
        .for('update')
      const old = locked.find((row) => row.id === credentialId)
      if (!old) throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
      await assertReplaceable(tx, old)

      const inheritable = await collectInheritable(tx, old, requester)

      let successor: Credential
      if ('id' in params.successor) {
        const found = locked.find((row) => row.id === existingId)
        if (!found) throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
        await assertUsableAsSuccessor(tx, old, found)
        successor = found
      } else {
        successor = await insertSuccessor(tx, params, old, inherit.owners && inheritable.admins.length > 0)
      }

      await applyInheritance(tx, { actor, organizationId, old, successor, inherit, inheritable })

      const log = (action: 'CREDENTIAL_REPLACE' | 'CREDENTIAL_PLANNED_ACTION_UPDATE', resourceId: string, before: Record<string, unknown> | null, after: Record<string, unknown>) =>
        createAuditLog(
          {
            organizationId,
            actor,
            action: AUDIT_ACTIONS[action],
            resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
            resourceId,
            before,
            after,
          },
          tx,
        )

      if (params.planRevoke && old.plannedAction !== 'revoke') {
        await tx
          .update(identityCredentials)
          .set({ plannedAction: 'revoke', updatedAt: new Date() })
          .where(ownedCredential(old.id, organizationId))
        await log('CREDENTIAL_PLANNED_ACTION_UPDATE', old.id, { plannedAction: old.plannedAction }, { plannedAction: 'revoke' })
      }
      await log('CREDENTIAL_REPLACE', old.id, null, { replacedByCredentialId: successor.id })
      await log('CREDENTIAL_REPLACE', successor.id, null, { replacesCredentialId: old.id })

      return { successorId: successor.id }
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new CredentialServiceError('この Credential は、すでに新しいキーに引き継いでいます', 'ALREADY_REPLACED')
    }
    throw err
  }
}

/** 新しいキーを登録する。古いキーから管理者を引き継がないときは、操作した人を管理者にする */
async function insertSuccessor(
  tx: Tx,
  params: ReplaceCredentialParams,
  old: Credential,
  willInheritAdmins: boolean,
): Promise<Credential> {
  const { actor, organizationId, requester } = params
  const { name, identifierHint } = params.successor as { name?: string; identifierHint?: string }
  const adminUserIds = willInheritAdmins ? [] : [requester.userId]
  const created = await insertCredentialInTx(tx, {
    id: createId(),
    organizationId,
    values: {
      serviceId: old.serviceId,
      keyTypeId: old.keyTypeId,
      ...(name ? { name } : {}),
      ...(identifierHint?.trim() ? { identifierHint: identifierHint.trim() } : {}),
    },
    enrichedBy: actor.actorId,
    enrichmentSource: 'web',
  })
  await createAuditLog(
    {
      organizationId,
      actor,
      action: AUDIT_ACTIONS.CREDENTIAL_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: created.id,
      after: { serviceId: old.serviceId, keyTypeId: old.keyTypeId, adminUserIds },
    },
    tx,
  )
  await insertCredentialAdminsInTx(tx, { actor, organizationId, credentialId: created.id, adminUserIds })
  return created
}

async function applyInheritance(
  tx: Tx,
  params: {
    actor: HumanActor
    organizationId: string
    old: Credential
    successor: Credential
    inherit: ReplacementInherit
    inheritable: Awaited<ReturnType<typeof collectInheritable>>
  },
) {
  const { actor, organizationId, old, successor, inherit, inheritable } = params

  // 古いキーで未設定の項目は、新しいキーの値を消さずに残す
  const values: Partial<Pick<Credential, 'ownerTeamId' | 'purpose' | 'sensitivityLevel' | 'rotationPeriodDays'>> = {}
  if (inherit.owners && inheritable.ownerTeam) values.ownerTeamId = inheritable.ownerTeam.id
  if (inherit.purpose && old.purpose) values.purpose = old.purpose
  if (inherit.sensitivity) {
    values.sensitivityLevel = old.sensitivityLevel
    if (old.rotationPeriodDays !== null) values.rotationPeriodDays = old.rotationPeriodDays
  }
  const changedKeys = (Object.keys(values) as (keyof typeof values)[]).filter((key) => values[key] !== successor[key])

  await tx
    .update(identityCredentials)
    .set({ ...values, replacesCredentialId: old.id, updatedAt: new Date() })
    .where(ownedCredential(successor.id, organizationId))

  if (changedKeys.length > 0) {
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: successor.id,
        before: Object.fromEntries(changedKeys.map((key) => [key, successor[key]])),
        after: Object.fromEntries(changedKeys.map((key) => [key, values[key]])),
      },
      tx,
    )
  }

  // 新しいキーにすでにあるものは飛ばす
  if (inherit.locations && inheritable.locationIds.length > 0) {
    const added = await tx
      .insert(nhiLinks)
      .values(inheritable.locationIds.map((locationId) => ({ id: createId(), locationId, credentialId: successor.id })))
      .onConflictDoNothing()
      .returning()
    for (const link of added) {
      await createAuditLog(
        {
          organizationId,
          actor,
          action: AUDIT_ACTIONS.NHI_LINK_CREATE,
          resourceType: RESOURCE_TYPES.NHI_LINK,
          resourceId: link.id,
          after: { credentialId: successor.id, locationId: link.locationId },
        },
        tx,
      )
    }
  }

  if (inherit.owners) {
    const current = await tx
      .select({ userId: credentialAdmins.userId })
      .from(credentialAdmins)
      .where(eq(credentialAdmins.credentialId, successor.id))
    const currentIds = new Set(current.map((row) => row.userId))
    await insertCredentialAdminsInTx(tx, {
      actor,
      organizationId,
      credentialId: successor.id,
      adminUserIds: inheritable.admins.map((admin) => admin.id).filter((id) => !currentIds.has(id)),
    })
  }

  if (inherit.notes && inheritable.notes.length > 0) {
    const added = await tx
      .insert(noteCredentials)
      .values(inheritable.notes.map((note) => ({ id: createId(), noteId: note.id, credentialId: successor.id })))
      .onConflictDoNothing()
      .returning()
    for (const { noteId } of added) {
      const common = { organizationId, actor, action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD }
      const noteTitle = inheritable.notes.find((note) => note.id === noteId)?.title
      // ノートへの追加は、ノート側と Credential 側の両方の履歴に残す（note-service.ts と同じ）
      await createAuditLog(
        { ...common, resourceType: RESOURCE_TYPES.NOTE, resourceId: noteId, after: { credentialIds: [successor.id] } },
        tx,
      )
      await createAuditLog(
        {
          ...common,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          resourceId: successor.id,
          after: { noteId, noteTitle },
        },
        tx,
      )
    }
  }
}

export type UndoCredentialReplacementParams = {
  actor: HumanActor
  organizationId: string
  /** 古いキー */
  credentialId: string
}

/** 入れ替えの記録だけを消す。引き継いだ値と廃止予定は元に戻さない */
export async function undoCredentialReplacement(params: UndoCredentialReplacementParams): Promise<void> {
  const { actor, organizationId, credentialId } = params
  await db.transaction(async (tx) => {
    const [successor] = await tx
      .update(identityCredentials)
      .set({ replacesCredentialId: null, updatedAt: new Date() })
      .where(replacedBy(credentialId, organizationId))
      .returning({ id: identityCredentials.id })
    if (!successor) throw new CredentialServiceError('Replacement not found', 'NOT_FOUND')

    const entries = [
      { resourceId: credentialId, before: { replacedByCredentialId: successor.id } },
      { resourceId: successor.id, before: { replacesCredentialId: credentialId } },
    ]
    for (const entry of entries) {
      await createAuditLog(
        {
          organizationId,
          actor,
          action: AUDIT_ACTIONS.CREDENTIAL_REPLACE_UNDO,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          ...entry,
        },
        tx,
      )
    }
  })
}

const summaryColumns = {
  id: identityCredentials.id,
  name: identityCredentials.name,
  identifierHint: identityCredentials.identifierHint,
  status: identityCredentials.status,
  issuerStatus: identityCredentials.issuerStatus,
  issuerMissingSince: identityCredentials.issuerMissingSince,
  plannedAction: identityCredentials.plannedAction,
}

/** 入れ替え元と入れ替え先。詳細画面で互いに行き来するために使う */
export async function getCredentialReplacements(
  organizationId: string,
  credential: { id: string; replacesCredentialId: string | null },
) {
  const [replaces, successors] = await Promise.all([
    credential.replacesCredentialId
      ? db
          .select(summaryColumns)
          .from(identityCredentials)
          .where(ownedCredential(credential.replacesCredentialId, organizationId))
      : [],
    db.select(summaryColumns).from(identityCredentials).where(replacedBy(credential.id, organizationId)),
  ])
  return { replaces: replaces[0] ?? null, replacedBy: successors[0] ?? null }
}
