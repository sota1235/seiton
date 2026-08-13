import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { locationServicePresets } from '../schema/location-service-presets'
import { locationServices } from '../schema/location-services'
import { locationTypes } from '../schema/location-types'
import { identityLocations } from '../schema/identity-locations'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { isUniqueViolation } from './db-errors'

export class LocationConfigError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'DUPLICATE' | 'IN_USE' | 'PRESET_IMMUTABLE' | 'INACTIVE_SERVICE' | 'TENANT_MISMATCH',
  ) {
    super(message)
    this.name = 'LocationConfigError'
  }
}

type ActorInfo = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

// ---------- Presets ----------

export async function getLocationServicePresets(organizationId: string) {
  const presets = await db.query.locationServicePresets.findMany({
    orderBy: (t, { asc }) => asc(t.displayOrder),
    with: {
      typePresets: {
        orderBy: (t, { asc }) => asc(t.displayOrder),
      },
    },
  })

  // 有効化済みのプリセットIDを取得（isActive: true のみ）
  const activatedServices = await db.query.locationServices.findMany({
    where: and(
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.isActive, true),
    ),
  })
  const activatedPresetIds = new Set(
    activatedServices
      .filter((s) => s.presetId !== null)
      .map((s) => s.presetId!),
  )

  return presets.map((preset) => ({
    id: preset.id,
    name: preset.name,
    integrationType: preset.integrationType,
    isActivated: activatedPresetIds.has(preset.id),
    types: preset.typePresets.map((t) => ({
      id: t.id,
      name: t.name,
    })),
  }))
}

// ---------- Active Services ----------

export async function getActiveLocationServices(organizationId: string) {
  const services = await db.query.locationServices.findMany({
    where: and(
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.isActive, true),
    ),
    with: {
      types: true,
    },
  })

  return services.map((svc) => ({
    id: svc.id,
    name: svc.name,
    isPreset: svc.presetId !== null,
    isActive: svc.isActive,
    types: svc.types.map((t) => ({
      id: t.id,
      name: t.name,
      isPreset: t.presetId !== null,
    })),
  }))
}

// ---------- Activate Preset ----------

export async function activateLocationPreset(
  organizationId: string,
  presetId: string,
  actor: ActorInfo,
) {
  const preset = await db.query.locationServicePresets.findFirst({
    where: eq(locationServicePresets.id, presetId),
    with: {
      typePresets: true,
    },
  })

  if (!preset) {
    throw new LocationConfigError('Preset not found', 'NOT_FOUND')
  }

  // 既に有効化済みか確認
  const existing = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.presetId, presetId),
    ),
  })

  if (existing) {
    if (!existing.isActive) {
      // 再有効化: UPDATE + 監査ログをトランザクションで実行
      const result = await db.transaction(async (tx) => {
        await tx
          .update(locationServices)
          .set({ isActive: true, updatedAt: new Date() })
          .where(eq(locationServices.id, existing.id))

        await createAuditLog({
          organizationId,
          ...actor,
          action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_ACTIVATE,
          resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
          resourceId: existing.id,
          after: { presetName: preset.name, reactivated: true },
        }, tx)

        return { serviceId: existing.id }
      })
      // 有効化後にプリセットへ追加されたタイプがあれば補充する
      await syncMissingPresetTypes(existing.id, preset.typePresets)
      return result
    }
    throw new LocationConfigError('Preset is already activated', 'DUPLICATE')
  }

  // トランザクション内でサービス + タイプを作成
  try {
    return await db.transaction(async (tx) => {
      const serviceId = createId()

      await tx.insert(locationServices).values({
        id: serviceId,
        organizationId,
        presetId: preset.id,
        name: preset.name,
      })

      for (const typePreset of preset.typePresets) {
        await tx.insert(locationTypes).values({
          id: createId(),
          serviceId,
          presetId: typePreset.id,
          name: typePreset.name,
          key: typePreset.key,
        })
      }

      await createAuditLog({
        organizationId,
        ...actor,
        action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_ACTIVATE,
        resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
        resourceId: serviceId,
        after: { presetName: preset.name, typeCount: preset.typePresets.length },
      }, tx)

      return { serviceId }
    })
  } catch (err) {
    // check-then-insert の同時実行競合（API とスキャナの同時有効化等）。
    // 相手側の有効化が成立しているので冪等に成功として扱う
    if (isUniqueViolation(err)) {
      const concurrent = await db.query.locationServices.findFirst({
        where: and(
          eq(locationServices.organizationId, organizationId),
          eq(locationServices.presetId, presetId),
        ),
      })
      if (concurrent) {
        return { serviceId: concurrent.id }
      }
    }
    throw err
  }
}

/**
 * プリセットに後から追加されたタイプを、有効化済みサービスへ補充する。
 * これがないと、既存組織ではプリセットの新タイプが永久に配布されず
 * スキャナが該当種別を warn + skip し続ける
 */
async function syncMissingPresetTypes(
  serviceId: string,
  typePresets: { id: string; name: string; key: string }[],
) {
  if (typePresets.length === 0) return

  const existingTypes = await db.query.locationTypes.findMany({
    where: eq(locationTypes.serviceId, serviceId),
  })
  const existingPresetIds = new Set(
    existingTypes.filter((t) => t.presetId !== null).map((t) => t.presetId!),
  )
  const missing = typePresets.filter((tp) => !existingPresetIds.has(tp.id))
  if (missing.length === 0) return

  // 同時実行と衝突しても冪等になるよう onConflictDoNothing で挿入する
  await db
    .insert(locationTypes)
    .values(missing.map((tp) => ({
      id: createId(),
      serviceId,
      presetId: tp.id,
      name: tp.name,
      key: tp.key,
    })))
    .onConflictDoNothing()
}

// ---------- Deactivate Preset ----------

export async function deactivateLocationPreset(
  organizationId: string,
  serviceId: string,
  actor: ActorInfo,
) {
  const service = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.id, serviceId),
      eq(locationServices.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new LocationConfigError('Service not found', 'NOT_FOUND')
  }

  // 使用中チェック + UPDATE + 監査ログをトランザクションで実行
  // NOTE: soft-delete 済み（deleted_at あり）の location は UI に表示されず
  // ユーザーが解消できないため、使用中とはみなさない
  await db.transaction(async (tx) => {
    const usedLocation = await tx.query.identityLocations.findFirst({
      where: and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.serviceId, serviceId),
        isNull(identityLocations.deletedAt),
      ),
    })

    if (usedLocation) {
      throw new LocationConfigError(
        'このサービスは location で使用されています。先に location のサービスを変更してください',
        'IN_USE',
      )
    }

    await tx
      .update(locationServices)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(locationServices.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_DEACTIVATE,
      resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
      resourceId: serviceId,
      before: { isActive: true },
      after: { isActive: false },
    }, tx)
  })
}

// ---------- Custom Service ----------

export async function createCustomLocationService(
  organizationId: string,
  name: string,
  actor: ActorInfo,
) {
  const existing = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.name, name),
    ),
  })

  if (existing) {
    throw new LocationConfigError('同名のサービスが既に存在します', 'DUPLICATE')
  }

  const id = createId()

  await db.transaction(async (tx) => {
    await tx.insert(locationServices).values({
      id,
      organizationId,
      presetId: null,
      name,
    })

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.LOCATION_CUSTOM_SERVICE_CREATE,
      resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
      resourceId: id,
      after: { name },
    }, tx)
  })

  return { id, name }
}

// ---------- Rename Custom Service ----------

export async function renameCustomLocationService(
  organizationId: string,
  serviceId: string,
  name: string,
  actor: ActorInfo,
) {
  const service = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.id, serviceId),
      eq(locationServices.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new LocationConfigError('Service not found', 'NOT_FOUND')
  }

  if (service.presetId !== null) {
    throw new LocationConfigError('プリセットサービスは変更できません', 'PRESET_IMMUTABLE')
  }

  if (service.name === name) {
    return { id: serviceId, name }
  }

  const duplicate = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.name, name),
    ),
  })

  if (duplicate) {
    throw new LocationConfigError('同名のサービスが既に存在します', 'DUPLICATE')
  }

  await db.transaction(async (tx) => {
    await tx
      .update(locationServices)
      .set({ name, updatedAt: new Date() })
      .where(eq(locationServices.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.LOCATION_CUSTOM_SERVICE_UPDATE,
      resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
      resourceId: serviceId,
      before: { name: service.name },
      after: { name },
    }, tx)
  })

  return { id: serviceId, name }
}

// ---------- Delete Custom Service ----------

export async function deleteCustomLocationService(
  organizationId: string,
  serviceId: string,
  actor: ActorInfo,
) {
  const service = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.id, serviceId),
      eq(locationServices.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new LocationConfigError('Service not found', 'NOT_FOUND')
  }

  if (service.presetId !== null) {
    throw new LocationConfigError('プリセットサービスは削除できません。無効化を使用してください', 'PRESET_IMMUTABLE')
  }

  // 使用中チェック + DELETE + 監査ログをトランザクションで実行
  await db.transaction(async (tx) => {
    const usedLocation = await tx.query.identityLocations.findFirst({
      where: and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.serviceId, serviceId),
      ),
    })

    if (usedLocation) {
      throw new LocationConfigError(
        'このサービスは location で使用されています',
        'IN_USE',
      )
    }

    // location_types は ON DELETE CASCADE で自動削除
    await tx
      .delete(locationServices)
      .where(eq(locationServices.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.LOCATION_CUSTOM_SERVICE_DELETE,
      resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
      resourceId: serviceId,
      before: { name: service.name },
    }, tx)
  })
}

// ---------- Custom Type ----------

export async function createCustomLocationType(
  organizationId: string,
  serviceId: string,
  name: string,
  actor: ActorInfo,
) {
  const service = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.id, serviceId),
      eq(locationServices.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new LocationConfigError('Service not found', 'NOT_FOUND')
  }

  if (!service.isActive) {
    throw new LocationConfigError('無効化されたサービスにはタイプを追加できません', 'INACTIVE_SERVICE')
  }

  const existingType = await db.query.locationTypes.findFirst({
    where: and(
      eq(locationTypes.serviceId, serviceId),
      eq(locationTypes.name, name),
    ),
  })

  if (existingType) {
    throw new LocationConfigError('同名のタイプが既に存在します', 'DUPLICATE')
  }

  const id = createId()

  await db.transaction(async (tx) => {
    await tx.insert(locationTypes).values({
      id,
      serviceId,
      presetId: null,
      name,
      key: null,
    })

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.LOCATION_CUSTOM_TYPE_CREATE,
      resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
      resourceId: id,
      after: { serviceId, name },
    }, tx)
  })

  return { id, name }
}

// ---------- Delete Custom Type ----------

export async function deleteCustomLocationType(
  organizationId: string,
  serviceId: string,
  typeId: string,
  actor: ActorInfo,
) {
  const type = await db.query.locationTypes.findFirst({
    where: eq(locationTypes.id, typeId),
    with: {
      service: true,
    },
  })

  if (!type) {
    throw new LocationConfigError('Type not found', 'NOT_FOUND')
  }

  // 組織だけでなく、リクエストされたサービス配下のタイプであることも検証する
  // （別サービスのタイプ ID を渡された場合に誤削除しない）
  if (type.service.organizationId !== organizationId || type.serviceId !== serviceId) {
    throw new LocationConfigError('Type not found', 'NOT_FOUND')
  }

  if (type.presetId !== null) {
    throw new LocationConfigError('プリセットタイプは削除できません', 'PRESET_IMMUTABLE')
  }

  // 使用中チェック + DELETE + 監査ログをトランザクションで実行
  await db.transaction(async (tx) => {
    const usedLocation = await tx.query.identityLocations.findFirst({
      where: and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.typeId, typeId),
      ),
    })

    if (usedLocation) {
      throw new LocationConfigError(
        'このタイプは location で使用されています',
        'IN_USE',
      )
    }

    await tx
      .delete(locationTypes)
      .where(eq(locationTypes.id, typeId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.LOCATION_CUSTOM_TYPE_DELETE,
      resourceType: RESOURCE_TYPES.LOCATION_SERVICE,
      resourceId: typeId,
      before: { name: type.name, serviceId: type.serviceId },
    }, tx)
  })
}

// ---------- Resolve Type by Preset Key ----------

/**
 * スキャナ用: プリセットの機械可読キー（例: github_repo_secret）から
 * 組織の serviceId / typeId を解決する。未有効化などで解決できない場合は null。
 */
export async function resolveLocationType(
  organizationId: string,
  presetKey: string,
): Promise<{ serviceId: string; typeId: string } | null> {
  // key はプリセット単位でユニークだが組織ごとにコピーされるため、
  // location_services への JOIN で組織・有効状態を SQL 側で絞り込む
  const [match] = await db
    .select({ serviceId: locationTypes.serviceId, typeId: locationTypes.id })
    .from(locationTypes)
    .innerJoin(locationServices, eq(locationTypes.serviceId, locationServices.id))
    .where(and(
      eq(locationTypes.key, presetKey),
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.isActive, true),
    ))
    .limit(1)

  return match ?? null
}

export async function validateLocationServiceTypeBelongsToOrg(
  organizationId: string,
  serviceId: string,
  typeId: string,
): Promise<void> {
  const service = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.id, serviceId),
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.isActive, true),
    ),
    with: {
      types: true,
    },
  })

  if (!service) {
    throw new LocationConfigError(
      'Service not found or does not belong to this organization',
      'TENANT_MISMATCH',
    )
  }

  const type = service.types.find((t) => t.id === typeId)
  if (!type) {
    throw new LocationConfigError(
      'Type not found or does not belong to this service',
      'TENANT_MISMATCH',
    )
  }
}

// ---------- Auto-activate for Integration ----------

export async function autoActivateLocationForIntegration(
  organizationId: string,
  integrationType: string,
  actor: ActorInfo,
) {
  const matchingPreset = await db.query.locationServicePresets.findFirst({
    where: eq(locationServicePresets.integrationType, integrationType),
    with: {
      typePresets: true,
    },
  })

  if (!matchingPreset) {
    return null
  }

  // 既に有効化済みか確認
  const existing = await db.query.locationServices.findFirst({
    where: and(
      eq(locationServices.organizationId, organizationId),
      eq(locationServices.presetId, matchingPreset.id),
    ),
  })

  if (existing?.isActive) {
    // 有効化後にプリセットへ追加されたタイプがあれば補充する
    // （スキャナ実行のたびに呼ばれるため、ここが新タイプの自己修復パスになる）
    await syncMissingPresetTypes(existing.id, matchingPreset.typePresets)
    return null
  }

  // 未有効化 or 無効化済みの再有効化は activateLocationPreset に委譲
  return activateLocationPreset(organizationId, matchingPreset.id, actor)
}
