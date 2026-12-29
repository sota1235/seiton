import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import {
  createOwnerResolver,
  type OwnerDirectory,
  type OwnerLabel,
  type OwnerLabelKeys,
  type UnresolvedOwnerLabel,
} from '@seiton/shared'
import type { db } from '../index'
import type { Actor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { identityLocations } from '../schema/identity-locations'
import { locationAdmins } from '../schema/location-admins'
import { teams } from '../schema/teams'
import { users } from '../schema/users'

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

export type SyncLocationOwnersParams = {
  organizationId: string
  integrationId: string
  /** 読み取るラベルのキー。null にした項目は、以前にラベルから設定した分を外す */
  keys: OwnerLabelKeys
  /** 同じトランザクションの最初に loadOwnerDirectoryInTx で読んだもの */
  directory: OwnerDirectory
  /** 今回のスキャンで見つかった Location の識別子 → ラベル。含まれない Location には触れない */
  labelsByIdentifier: Map<string, OwnerLabel[]>
  actor: Actor
}

export type SyncLocationOwnersResult = {
  /** オーナーチームか管理者が変わった Location の数 */
  changed: number
  /** チームやユーザーを決められなかった値（重複なし）と、そのラベルが付いた Location の数 */
  unresolved: (UnresolvedOwnerLabel & { locationCount: number; exampleIdentifier: string })[]
}

/**
 * ラベルと照合するチームとユーザーを読み、トランザクションが終わるまで削除されないようロックする。
 * チームの削除（deleteTeam）はチーム → Location の順にロックするため、デッドロックしないよう
 * Location を書き込む前に呼ぶ
 */
export async function loadOwnerDirectoryInTx(
  tx: Tx,
  organizationId: string,
  keys: OwnerLabelKeys,
): Promise<OwnerDirectory> {
  return {
    teams: keys.team
      ? await tx
          .select({ id: teams.id, name: teams.name })
          .from(teams)
          .where(eq(teams.organizationId, organizationId))
          .orderBy(teams.id)
          .for('key share')
      : [],
    users: keys.admin
      ? await tx
          .select({ id: users.id, email: users.email })
          .from(users)
          .where(and(eq(users.organizationId, organizationId), isNull(users.removedAt)))
          // user-service の lockAdminsAndFindTarget と同じく、組織の管理者を先にロックする
          .orderBy(desc(eq(users.role, 'admin')), users.id)
          .for('share')
      : [],
  }
}

/**
 * 接続先のラベルに合わせて、Location のオーナーチームと管理者をそろえる（ADR 031）。
 * Location の登録・更新が終わった後に呼ぶ。人が追加した管理者（source = 'manual'）は外さない
 */
export async function syncLocationOwnersInTx(
  tx: Tx,
  params: SyncLocationOwnersParams,
): Promise<SyncLocationOwnersResult> {
  const { organizationId, integrationId, keys, labelsByIdentifier, actor } = params

  const locations = (
    await tx
      .select({
        id: identityLocations.id,
        identifier: identityLocations.identifier,
        ownerTeamId: identityLocations.ownerTeamId,
      })
      .from(identityLocations)
      .where(
        and(
          eq(identityLocations.organizationId, organizationId),
          eq(identityLocations.integrationId, integrationId),
          isNull(identityLocations.archivedAt),
        ),
      )
  ).filter((location) => labelsByIdentifier.has(location.identifier))
  if (locations.length === 0) return { changed: 0, unresolved: [] }

  const resolveOwners = createOwnerResolver(params.directory, keys)

  const adminRows = await tx
    .select({
      id: locationAdmins.id,
      locationId: locationAdmins.locationId,
      userId: locationAdmins.userId,
      source: locationAdmins.source,
    })
    .from(locationAdmins)
    .innerJoin(identityLocations, eq(locationAdmins.locationId, identityLocations.id))
    .where(
      and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.integrationId, integrationId),
      ),
    )
  const adminsByLocation = new Map<string, typeof adminRows>()
  for (const row of adminRows) {
    const rows = adminsByLocation.get(row.locationId)
    if (rows) rows.push(row)
    else adminsByLocation.set(row.locationId, [row])
  }

  const unresolved = new Map<string, SyncLocationOwnersResult['unresolved'][number]>()
  let changed = 0

  for (const location of locations) {
    const owners = resolveOwners(labelsByIdentifier.get(location.identifier)!)

    const missed = new Map(owners.unresolved.map((label) => [JSON.stringify([label.key, label.value]), label]))
    for (const [id, label] of missed) {
      const seen = unresolved.get(id)
      if (seen) seen.locationCount++
      else unresolved.set(id, { ...label, locationCount: 1, exampleIdentifier: location.identifier })
    }

    const audit = {
      organizationId,
      actor,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: location.id,
    }
    let locationChanged = false

    if (location.ownerTeamId !== owners.teamId) {
      await tx
        .update(identityLocations)
        .set({ ownerTeamId: owners.teamId, updatedAt: new Date() })
        .where(eq(identityLocations.id, location.id))
      await createAuditLog(
        {
          ...audit,
          action: AUDIT_ACTIONS.LOCATION_UPDATE,
          before: { ownerTeamId: location.ownerTeamId },
          after: { ownerTeamId: owners.teamId },
        },
        tx,
      )
      locationChanged = true
    }

    const current = adminsByLocation.get(location.id) ?? []
    const stale = current.filter((row) => row.source === 'label' && !owners.adminUserIds.includes(row.userId))
    const missing = owners.adminUserIds.filter((userId) => !current.some((row) => row.userId === userId))

    if (stale.length > 0) {
      // 読み取った後に、引き継ぎなどで人が設定した管理者に変わった行は残す
      const removed = await tx
        .delete(locationAdmins)
        .where(
          and(
            inArray(
              locationAdmins.id,
              stale.map((row) => row.id),
            ),
            eq(locationAdmins.source, 'label'),
          ),
        )
        .returning({ userId: locationAdmins.userId })
      for (const { userId } of removed) {
        await createAuditLog({ ...audit, action: AUDIT_ACTIONS.LOCATION_ADMIN_REMOVE, before: { userId } }, tx)
        locationChanged = true
      }
    }
    if (missing.length > 0) {
      // スキャンの間に、画面から同じ人が追加されていることがある
      const added = await tx
        .insert(locationAdmins)
        .values(missing.map((userId) => ({ id: createId(), locationId: location.id, userId, source: 'label' as const })))
        .onConflictDoNothing()
        .returning({ userId: locationAdmins.userId })
      for (const { userId } of added) {
        await createAuditLog({ ...audit, action: AUDIT_ACTIONS.LOCATION_ADMIN_ADD, after: { userId } }, tx)
        locationChanged = true
      }
    }

    if (locationChanged) changed++
  }

  return { changed, unresolved: [...unresolved.values()] }
}
