import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { servicePresets } from '../schema/service-presets'
import { services } from '../schema/services'
import { credentialKeyTypes } from '../schema/credential-key-types'
import { locationTypes } from '../schema/location-types'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { isUniqueViolation } from './db-errors'

/**
 * Credential / Location 共有のサービス設定サービス（spec-unified-service.md）。
 * 旧 credential-config-service / location-config-service を統合したもの
 */
export class ServiceConfigError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'DUPLICATE' | 'IN_USE' | 'PRESET_IMMUTABLE' | 'INACTIVE_SERVICE' | 'TENANT_MISMATCH',
  ) {
    super(message)
    this.name = 'ServiceConfigError'
  }
}

type ActorInfo = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

// ---------- Presets ----------

export async function getServicePresets(organizationId: string) {
  const presets = await db.query.servicePresets.findMany({
    orderBy: (t, { asc }) => asc(t.displayOrder),
    with: {
      keyTypePresets: {
        orderBy: (t, { asc }) => asc(t.displayOrder),
      },
      locationTypePresets: {
        orderBy: (t, { asc }) => asc(t.displayOrder),
      },
    },
  })

  // 有効化済みのプリセットIDを取得（isActive: true のみ）
  const activatedServices = await db.query.services.findMany({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.isActive, true),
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
    iconUrl: preset.iconUrl,
    integrationType: preset.integrationType,
    isActivated: activatedPresetIds.has(preset.id),
    keyTypes: preset.keyTypePresets.map((kt) => ({
      id: kt.id,
      name: kt.name,
    })),
    locationTypes: preset.locationTypePresets.map((t) => ({
      id: t.id,
      name: t.name,
    })),
  }))
}

// ---------- Active Services ----------

export async function getActiveServices(organizationId: string) {
  const activeServices = await db.query.services.findMany({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.isActive, true),
    ),
    with: {
      keyTypes: true,
      locationTypes: true,
    },
  })

  return activeServices.map((svc) => ({
    id: svc.id,
    name: svc.name,
    iconUrl: svc.iconUrl,
    isPreset: svc.presetId !== null,
    isActive: svc.isActive,
    keyTypes: svc.keyTypes.map((kt) => ({
      id: kt.id,
      name: kt.name,
      isPreset: kt.presetId !== null,
    })),
    locationTypes: svc.locationTypes.map((t) => ({
      id: t.id,
      name: t.name,
      isPreset: t.presetId !== null,
    })),
  }))
}

// ---------- Activate Preset ----------

export async function activatePreset(
  organizationId: string,
  presetId: string,
  actor: ActorInfo,
) {
  const preset = await db.query.servicePresets.findFirst({
    where: eq(servicePresets.id, presetId),
    with: {
      keyTypePresets: true,
      locationTypePresets: true,
    },
  })

  if (!preset) {
    throw new ServiceConfigError('Preset not found', 'NOT_FOUND')
  }

  // 既に有効化済みか確認
  const existing = await db.query.services.findFirst({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.presetId, presetId),
    ),
  })

  if (existing) {
    if (!existing.isActive) {
      // 再有効化: UPDATE + 監査ログをトランザクションで実行
      const result = await db.transaction(async (tx) => {
        await tx
          .update(services)
          .set({ isActive: true, updatedAt: new Date() })
          .where(eq(services.id, existing.id))

        await createAuditLog({
          organizationId,
          ...actor,
          action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
          resourceType: RESOURCE_TYPES.SERVICE,
          resourceId: existing.id,
          after: { presetName: preset.name, reactivated: true },
        }, tx)

        return { serviceId: existing.id }
      })
      // 有効化後にプリセットへ追加されたタイプがあれば補充する
      await syncMissingPresetTypes(existing.id, preset.keyTypePresets, preset.locationTypePresets)
      return result
    }
    throw new ServiceConfigError('Preset is already activated', 'DUPLICATE')
  }

  // トランザクション内でサービス + キータイプ + ロケーションタイプを作成
  try {
    return await db.transaction(async (tx) => {
      const serviceId = createId()

      await tx.insert(services).values({
        id: serviceId,
        organizationId,
        presetId: preset.id,
        name: preset.name,
        iconUrl: preset.iconUrl,
      })

      for (const ktPreset of preset.keyTypePresets) {
        await tx.insert(credentialKeyTypes).values({
          id: createId(),
          serviceId,
          presetId: ktPreset.id,
          name: ktPreset.name,
        })
      }

      for (const typePreset of preset.locationTypePresets) {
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
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        resourceType: RESOURCE_TYPES.SERVICE,
        resourceId: serviceId,
        after: {
          presetName: preset.name,
          keyTypeCount: preset.keyTypePresets.length,
          locationTypeCount: preset.locationTypePresets.length,
        },
      }, tx)

      return { serviceId }
    })
  } catch (err) {
    // check-then-insert の同時実行競合（API とスキャナの同時有効化等）。
    // 相手側の有効化が成立しているので冪等に成功として扱う
    if (isUniqueViolation(err)) {
      const concurrent = await db.query.services.findFirst({
        where: and(
          eq(services.organizationId, organizationId),
          eq(services.presetId, presetId),
        ),
      })
      if (concurrent) {
        return { serviceId: concurrent.id }
      }
      // 同名のカスタムサービスが既に存在するケース（services_org_name_unique 違反）。
      // 生の PostgresError を API 層へ漏らさず typed エラー（409）で返す
      const sameName = await db.query.services.findFirst({
        where: and(
          eq(services.organizationId, organizationId),
          eq(services.name, preset.name),
        ),
      })
      if (sameName) {
        throw new ServiceConfigError(
          `A custom service named "${preset.name}" already exists`,
          'DUPLICATE',
        )
      }
    }
    throw err
  }
}

/**
 * プリセットに後から追加されたキータイプ / ロケーションタイプを、
 * 有効化済みサービスへ補充する。これがないと既存組織では新タイプが
 * 永久に配布されず、スキャナが該当種別を warn + skip し続ける
 */
async function syncMissingPresetTypes(
  serviceId: string,
  keyTypePresets: { id: string; name: string }[],
  locationTypePresets: { id: string; name: string; key: string }[],
) {
  if (keyTypePresets.length > 0) {
    const existingKeyTypes = await db.query.credentialKeyTypes.findMany({
      where: eq(credentialKeyTypes.serviceId, serviceId),
    })
    const existingPresetIds = new Set(
      existingKeyTypes.filter((t) => t.presetId !== null).map((t) => t.presetId!),
    )
    const missing = keyTypePresets.filter((tp) => !existingPresetIds.has(tp.id))
    if (missing.length > 0) {
      // 同時実行と衝突しても冪等になるよう onConflictDoNothing で挿入する
      await db
        .insert(credentialKeyTypes)
        .values(missing.map((tp) => ({
          id: createId(),
          serviceId,
          presetId: tp.id,
          name: tp.name,
        })))
        .onConflictDoNothing()
    }
  }

  if (locationTypePresets.length > 0) {
    const existingTypes = await db.query.locationTypes.findMany({
      where: eq(locationTypes.serviceId, serviceId),
    })
    const existingPresetIds = new Set(
      existingTypes.filter((t) => t.presetId !== null).map((t) => t.presetId!),
    )
    const missing = locationTypePresets.filter((tp) => !existingPresetIds.has(tp.id))
    if (missing.length > 0) {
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
  }
}

// ---------- Deactivate Preset ----------

export async function deactivatePreset(
  organizationId: string,
  serviceId: string,
  actor: ActorInfo,
) {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new ServiceConfigError('Service not found', 'NOT_FOUND')
  }

  // 使用中チェック + UPDATE + 監査ログをトランザクションで実行。
  // credential / location の両方をチェックする。
  // NOTE: soft-delete 済み（archived_at あり）の location は使用中とみなさない
  await db.transaction(async (tx) => {
    const usedCredential = await tx.query.identityCredentials.findFirst({
      where: and(
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.serviceId, serviceId),
      ),
    })

    if (usedCredential) {
      throw new ServiceConfigError(
        'このサービスは credential で使用されています。先に credential のサービスを変更してください',
        'IN_USE',
      )
    }

    const usedLocation = await tx.query.identityLocations.findFirst({
      where: and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.serviceId, serviceId),
        isNull(identityLocations.archivedAt),
      ),
    })

    if (usedLocation) {
      throw new ServiceConfigError(
        'このサービスは location で使用されています。先に location のサービスを変更してください',
        'IN_USE',
      )
    }

    await tx
      .update(services)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(services.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.SERVICE_PRESET_DEACTIVATE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: serviceId,
      before: { isActive: true },
      after: { isActive: false },
    }, tx)
  })
}

// ---------- Custom Service ----------

export async function createCustomService(
  organizationId: string,
  name: string,
  actor: ActorInfo,
) {
  const existing = await db.query.services.findFirst({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.name, name),
    ),
  })

  if (existing) {
    throw new ServiceConfigError('同名のサービスが既に存在します', 'DUPLICATE')
  }

  const id = createId()

  await db.transaction(async (tx) => {
    await tx.insert(services).values({
      id,
      organizationId,
      presetId: null,
      name,
      iconUrl: null,
    })

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_SERVICE_CREATE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: id,
      after: { name },
    }, tx)
  })

  return { id, name }
}

// ---------- Rename Custom Service ----------

export async function renameCustomService(
  organizationId: string,
  serviceId: string,
  name: string,
  actor: ActorInfo,
) {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new ServiceConfigError('Service not found', 'NOT_FOUND')
  }

  if (service.presetId !== null) {
    throw new ServiceConfigError('プリセットサービスは変更できません', 'PRESET_IMMUTABLE')
  }

  if (service.name === name) {
    return { id: serviceId, name }
  }

  const duplicate = await db.query.services.findFirst({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.name, name),
    ),
  })

  if (duplicate) {
    throw new ServiceConfigError('同名のサービスが既に存在します', 'DUPLICATE')
  }

  await db.transaction(async (tx) => {
    await tx
      .update(services)
      .set({ name, updatedAt: new Date() })
      .where(eq(services.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_SERVICE_UPDATE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: serviceId,
      before: { name: service.name },
      after: { name },
    }, tx)
  })

  return { id: serviceId, name }
}

// ---------- Delete Custom Service ----------

export async function deleteCustomService(
  organizationId: string,
  serviceId: string,
  actor: ActorInfo,
) {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new ServiceConfigError('Service not found', 'NOT_FOUND')
  }

  if (service.presetId !== null) {
    throw new ServiceConfigError('プリセットサービスは削除できません。無効化を使用してください', 'PRESET_IMMUTABLE')
  }

  // 使用中チェック + DELETE + 監査ログをトランザクションで実行。
  // credential / location の両方をチェックする（soft-delete 済み location も
  // FK が物理削除をブロックするため対象に含める）
  await db.transaction(async (tx) => {
    const usedCredential = await tx.query.identityCredentials.findFirst({
      where: and(
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.serviceId, serviceId),
      ),
    })

    if (usedCredential) {
      throw new ServiceConfigError('このサービスは credential で使用されています', 'IN_USE')
    }

    const usedLocation = await tx.query.identityLocations.findFirst({
      where: and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.serviceId, serviceId),
      ),
    })

    if (usedLocation) {
      throw new ServiceConfigError('このサービスは location で使用されています', 'IN_USE')
    }

    // credential_key_types / location_types は ON DELETE CASCADE で自動削除
    await tx
      .delete(services)
      .where(eq(services.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_SERVICE_DELETE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: serviceId,
      before: { name: service.name },
    }, tx)
  })
}

// ---------- Custom Key Type ----------

export async function createCustomKeyType(
  organizationId: string,
  serviceId: string,
  name: string,
  actor: ActorInfo,
) {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new ServiceConfigError('Service not found', 'NOT_FOUND')
  }

  if (!service.isActive) {
    throw new ServiceConfigError('無効化されたサービスにはキータイプを追加できません', 'INACTIVE_SERVICE')
  }

  const existingKeyType = await db.query.credentialKeyTypes.findFirst({
    where: and(
      eq(credentialKeyTypes.serviceId, serviceId),
      eq(credentialKeyTypes.name, name),
    ),
  })

  if (existingKeyType) {
    throw new ServiceConfigError('同名のキータイプが既に存在します', 'DUPLICATE')
  }

  const id = createId()

  await db.transaction(async (tx) => {
    await tx.insert(credentialKeyTypes).values({
      id,
      serviceId,
      presetId: null,
      name,
    })

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_CREATE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: id,
      after: { serviceId, name },
    }, tx)
  })

  return { id, name }
}

// ---------- Delete Custom Key Type ----------

export async function deleteCustomKeyType(
  organizationId: string,
  serviceId: string,
  keyTypeId: string,
  actor: ActorInfo,
) {
  const keyType = await db.query.credentialKeyTypes.findFirst({
    where: eq(credentialKeyTypes.id, keyTypeId),
    with: {
      service: true,
    },
  })

  if (!keyType) {
    throw new ServiceConfigError('Key type not found', 'NOT_FOUND')
  }

  // 組織だけでなく、リクエストされたサービス配下のキータイプであることも検証する
  if (keyType.service.organizationId !== organizationId || keyType.serviceId !== serviceId) {
    throw new ServiceConfigError('Key type not found', 'NOT_FOUND')
  }

  if (keyType.presetId !== null) {
    throw new ServiceConfigError('プリセットキータイプは削除できません', 'PRESET_IMMUTABLE')
  }

  // 使用中チェック + DELETE + 監査ログをトランザクションで実行
  await db.transaction(async (tx) => {
    const usedCredential = await tx.query.identityCredentials.findFirst({
      where: and(
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.keyTypeId, keyTypeId),
      ),
    })

    if (usedCredential) {
      throw new ServiceConfigError('このキータイプは credential で使用されています', 'IN_USE')
    }

    await tx
      .delete(credentialKeyTypes)
      .where(eq(credentialKeyTypes.id, keyTypeId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_DELETE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: keyTypeId,
      before: { name: keyType.name, serviceId: keyType.serviceId },
    }, tx)
  })
}

// ---------- Custom Location Type ----------

export async function createCustomLocationType(
  organizationId: string,
  serviceId: string,
  name: string,
  actor: ActorInfo,
) {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new ServiceConfigError('Service not found', 'NOT_FOUND')
  }

  if (!service.isActive) {
    throw new ServiceConfigError('無効化されたサービスにはタイプを追加できません', 'INACTIVE_SERVICE')
  }

  const existingType = await db.query.locationTypes.findFirst({
    where: and(
      eq(locationTypes.serviceId, serviceId),
      eq(locationTypes.name, name),
    ),
  })

  if (existingType) {
    throw new ServiceConfigError('同名のタイプが既に存在します', 'DUPLICATE')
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
      action: AUDIT_ACTIONS.CUSTOM_LOCATION_TYPE_CREATE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: id,
      after: { serviceId, name },
    }, tx)
  })

  return { id, name }
}

// ---------- Delete Custom Location Type ----------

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
    throw new ServiceConfigError('Type not found', 'NOT_FOUND')
  }

  // 組織だけでなく、リクエストされたサービス配下のタイプであることも検証する
  if (type.service.organizationId !== organizationId || type.serviceId !== serviceId) {
    throw new ServiceConfigError('Type not found', 'NOT_FOUND')
  }

  if (type.presetId !== null) {
    throw new ServiceConfigError('プリセットタイプは削除できません', 'PRESET_IMMUTABLE')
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
      throw new ServiceConfigError('このタイプは location で使用されています', 'IN_USE')
    }

    await tx
      .delete(locationTypes)
      .where(eq(locationTypes.id, typeId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_LOCATION_TYPE_DELETE,
      resourceType: RESOURCE_TYPES.SERVICE,
      resourceId: typeId,
      before: { name: type.name, serviceId: type.serviceId },
    }, tx)
  })
}

// ---------- Resolve (scanner) ----------

export async function resolveServiceKeyType(
  organizationId: string,
  serviceName: string,
  keyTypeName: string,
): Promise<{ serviceId: string; keyTypeId: string } | null> {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.name, serviceName),
      eq(services.isActive, true),
    ),
    with: {
      keyTypes: true,
    },
  })

  if (!service) return null

  const keyType = service.keyTypes.find((kt) => kt.name === keyTypeName)
  if (!keyType) return null

  return { serviceId: service.id, keyTypeId: keyType.id }
}

export async function resolveLocationType(
  organizationId: string,
  presetKey: string,
): Promise<{ serviceId: string; typeId: string } | null> {
  // key はプリセット単位でユニークだが組織ごとにコピーされるため、
  // services への JOIN で組織・有効状態を SQL 側で絞り込む
  const [match] = await db
    .select({ serviceId: locationTypes.serviceId, typeId: locationTypes.id })
    .from(locationTypes)
    .innerJoin(services, eq(locationTypes.serviceId, services.id))
    .where(and(
      eq(locationTypes.key, presetKey),
      eq(services.organizationId, organizationId),
      eq(services.isActive, true),
    ))
    .limit(1)

  return match ?? null
}

// ---------- Tenant validation ----------

export async function validateServiceKeyTypeBelongsToOrg(
  organizationId: string,
  serviceId: string,
  keyTypeId: string,
): Promise<void> {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
      eq(services.isActive, true),
    ),
    with: {
      keyTypes: true,
    },
  })

  if (!service) {
    throw new ServiceConfigError(
      'Service not found or does not belong to this organization',
      'TENANT_MISMATCH',
    )
  }

  const keyType = service.keyTypes.find((kt) => kt.id === keyTypeId)
  if (!keyType) {
    throw new ServiceConfigError(
      'Key type not found or does not belong to this service',
      'TENANT_MISMATCH',
    )
  }
}

export async function validateLocationServiceTypeBelongsToOrg(
  organizationId: string,
  serviceId: string,
  typeId: string,
): Promise<void> {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.id, serviceId),
      eq(services.organizationId, organizationId),
      eq(services.isActive, true),
    ),
    with: {
      locationTypes: true,
    },
  })

  if (!service) {
    throw new ServiceConfigError(
      'Service not found or does not belong to this organization',
      'TENANT_MISMATCH',
    )
  }

  const type = service.locationTypes.find((t) => t.id === typeId)
  if (!type) {
    throw new ServiceConfigError(
      'Type not found or does not belong to this service',
      'TENANT_MISMATCH',
    )
  }
}

// ---------- Auto-activate for Integration ----------

export async function autoActivateForIntegration(
  organizationId: string,
  integrationType: string,
  actor: ActorInfo,
) {
  const matchingPreset = await db.query.servicePresets.findFirst({
    where: eq(servicePresets.integrationType, integrationType),
    with: {
      keyTypePresets: true,
      locationTypePresets: true,
    },
  })

  if (!matchingPreset) {
    return null
  }

  // 既に有効化済みか確認
  const existing = await db.query.services.findFirst({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.presetId, matchingPreset.id),
    ),
  })

  if (existing?.isActive) {
    // 有効化後にプリセットへ追加されたタイプがあれば補充する
    // （スキャナ実行のたびに呼ばれるため、ここが新タイプの自己修復パスになる）
    await syncMissingPresetTypes(existing.id, matchingPreset.keyTypePresets, matchingPreset.locationTypePresets)
    return null
  }

  // 未有効化 or 無効化済みの再有効化は activatePreset に委譲
  return activatePreset(organizationId, matchingPreset.id, actor)
}
