import { and, eq, inArray } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { credentialServicePresets } from '../schema/credential-service-presets'
import { credentialServices } from '../schema/credential-services'
import { credentialKeyTypes } from '../schema/credential-key-types'
import { identityCredentials } from '../schema/identity-credentials'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { isUniqueViolation } from './db-errors'

export class CredentialConfigError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'DUPLICATE' | 'IN_USE' | 'PRESET_IMMUTABLE' | 'INACTIVE_SERVICE' | 'TENANT_MISMATCH',
  ) {
    super(message)
    this.name = 'CredentialConfigError'
  }
}

type ActorInfo = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

// ---------- Presets ----------

export async function getServicePresets(organizationId: string) {
  const presets = await db.query.credentialServicePresets.findMany({
    orderBy: (t, { asc }) => asc(t.displayOrder),
    with: {
      keyTypePresets: {
        orderBy: (t, { asc }) => asc(t.displayOrder),
      },
    },
  })

  // 有効化済みのプリセットIDを取得（isActive: true のみ）
  const activatedServices = await db.query.credentialServices.findMany({
    where: and(
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.isActive, true),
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
  }))
}

// ---------- Active Services ----------

export async function getActiveServices(organizationId: string) {
  const services = await db.query.credentialServices.findMany({
    where: and(
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.isActive, true),
    ),
    with: {
      keyTypes: true,
    },
  })

  return services.map((svc) => ({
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
  }))
}

// ---------- Activate Preset ----------

export async function activatePreset(
  organizationId: string,
  presetId: string,
  actor: ActorInfo,
) {
  const preset = await db.query.credentialServicePresets.findFirst({
    where: eq(credentialServicePresets.id, presetId),
    with: {
      keyTypePresets: true,
    },
  })

  if (!preset) {
    throw new CredentialConfigError('Preset not found', 'NOT_FOUND')
  }

  // 既に有効化済みか確認
  const existing = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.presetId, presetId),
    ),
  })

  if (existing) {
    if (!existing.isActive) {
      // 再有効化: UPDATE + 監査ログをトランザクションで実行
      return db.transaction(async (tx) => {
        await tx
          .update(credentialServices)
          .set({ isActive: true, updatedAt: new Date() })
          .where(eq(credentialServices.id, existing.id))

        await createAuditLog({
          organizationId,
          ...actor,
          action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
          resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
          resourceId: existing.id,
          after: { presetName: preset.name, reactivated: true },
        }, tx)

        return { serviceId: existing.id }
      })
    }
    throw new CredentialConfigError('Preset is already activated', 'DUPLICATE')
  }

  // トランザクション内でサービス + キータイプを作成
  try {
    return await db.transaction(async (tx) => {
      const serviceId = createId()

      await tx.insert(credentialServices).values({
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

      await createAuditLog({
        organizationId,
        ...actor,
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
        resourceId: serviceId,
        after: { presetName: preset.name, keyTypeCount: preset.keyTypePresets.length },
      }, tx)

      return { serviceId }
    })
  } catch (err) {
    // check-then-insert の同時実行競合（API とスキャナの同時有効化等）。
    // 相手側の有効化が成立しているので冪等に成功として扱う
    if (isUniqueViolation(err)) {
      const concurrent = await db.query.credentialServices.findFirst({
        where: and(
          eq(credentialServices.organizationId, organizationId),
          eq(credentialServices.presetId, presetId),
        ),
      })
      if (concurrent) {
        return { serviceId: concurrent.id }
      }
    }
    throw err
  }
}

// ---------- Deactivate Preset ----------

export async function deactivatePreset(
  organizationId: string,
  serviceId: string,
  actor: ActorInfo,
) {
  const service = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.id, serviceId),
      eq(credentialServices.organizationId, organizationId),
    ),
    with: {
      keyTypes: true,
    },
  })

  if (!service) {
    throw new CredentialConfigError('Service not found', 'NOT_FOUND')
  }

  // 使用中チェック + UPDATE + 監査ログをトランザクションで実行
  await db.transaction(async (tx) => {
    const keyTypeIds = service.keyTypes.map((kt) => kt.id)
    if (keyTypeIds.length > 0) {
      const usedCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          inArray(identityCredentials.keyTypeId, keyTypeIds),
        ),
      })

      if (usedCredential) {
        throw new CredentialConfigError(
          'このサービスは credential で使用されています。先に credential のサービスを変更してください',
          'IN_USE',
        )
      }
    }

    await tx
      .update(credentialServices)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(credentialServices.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.SERVICE_PRESET_DEACTIVATE,
      resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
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
  const existing = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.name, name),
    ),
  })

  if (existing) {
    throw new CredentialConfigError('同名のサービスが既に存在します', 'DUPLICATE')
  }

  const id = createId()

  await db.transaction(async (tx) => {
    await tx.insert(credentialServices).values({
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
      resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
      resourceId: id,
      after: { name },
    }, tx)
  })

  return { id, name }
}

// ---------- Delete Custom Service ----------

export async function deleteCustomService(
  organizationId: string,
  serviceId: string,
  actor: ActorInfo,
) {
  const service = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.id, serviceId),
      eq(credentialServices.organizationId, organizationId),
    ),
    with: {
      keyTypes: true,
    },
  })

  if (!service) {
    throw new CredentialConfigError('Service not found', 'NOT_FOUND')
  }

  if (service.presetId !== null) {
    throw new CredentialConfigError('プリセットサービスは削除できません。無効化を使用してください', 'PRESET_IMMUTABLE')
  }

  // 使用中チェック + DELETE + 監査ログをトランザクションで実行
  await db.transaction(async (tx) => {
    const keyTypeIds = service.keyTypes.map((kt) => kt.id)
    if (keyTypeIds.length > 0) {
      const usedCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          inArray(identityCredentials.keyTypeId, keyTypeIds),
        ),
      })

      if (usedCredential) {
        throw new CredentialConfigError(
          'このサービスは credential で使用されています',
          'IN_USE',
        )
      }
    }

    // credential_key_types は ON DELETE CASCADE で自動削除
    await tx
      .delete(credentialServices)
      .where(eq(credentialServices.id, serviceId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_SERVICE_DELETE,
      resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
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
  const service = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.id, serviceId),
      eq(credentialServices.organizationId, organizationId),
    ),
  })

  if (!service) {
    throw new CredentialConfigError('Service not found', 'NOT_FOUND')
  }

  if (!service.isActive) {
    throw new CredentialConfigError('無効化されたサービスにはキータイプを追加できません', 'INACTIVE_SERVICE')
  }

  const existingKeyType = await db.query.credentialKeyTypes.findFirst({
    where: and(
      eq(credentialKeyTypes.serviceId, serviceId),
      eq(credentialKeyTypes.name, name),
    ),
  })

  if (existingKeyType) {
    throw new CredentialConfigError('同名のキータイプが既に存在します', 'DUPLICATE')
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
      resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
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
    throw new CredentialConfigError('Key type not found', 'NOT_FOUND')
  }

  // 組織だけでなく、リクエストされたサービス配下のキータイプであることも検証する
  // （別サービスのキータイプ ID を渡された場合に誤削除しない）
  if (keyType.service.organizationId !== organizationId || keyType.serviceId !== serviceId) {
    throw new CredentialConfigError('Key type not found', 'NOT_FOUND')
  }

  if (keyType.presetId !== null) {
    throw new CredentialConfigError('プリセットキータイプは削除できません', 'PRESET_IMMUTABLE')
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
      throw new CredentialConfigError(
        'このキータイプは credential で使用されています',
        'IN_USE',
      )
    }

    await tx
      .delete(credentialKeyTypes)
      .where(eq(credentialKeyTypes.id, keyTypeId))

    await createAuditLog({
      organizationId,
      ...actor,
      action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_DELETE,
      resourceType: RESOURCE_TYPES.CREDENTIAL_SERVICE,
      resourceId: keyTypeId,
      before: { name: keyType.name, serviceId: keyType.serviceId },
    }, tx)
  })
}

// ---------- Resolve Service & Key Type ----------

export async function resolveServiceKeyType(
  organizationId: string,
  serviceName: string,
  keyTypeName: string,
): Promise<{ serviceId: string; keyTypeId: string } | null> {
  const service = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.name, serviceName),
      eq(credentialServices.isActive, true),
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

export async function validateServiceKeyTypeBelongsToOrg(
  organizationId: string,
  serviceId: string,
  keyTypeId: string,
): Promise<void> {
  const service = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.id, serviceId),
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.isActive, true),
    ),
    with: {
      keyTypes: true,
    },
  })

  if (!service) {
    throw new CredentialConfigError(
      'Service not found or does not belong to this organization',
      'TENANT_MISMATCH',
    )
  }

  const keyType = service.keyTypes.find((kt) => kt.id === keyTypeId)
  if (!keyType) {
    throw new CredentialConfigError(
      'Key type not found or does not belong to this service',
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
  const matchingPreset = await db.query.credentialServicePresets.findFirst({
    where: eq(credentialServicePresets.integrationType, integrationType),
  })

  if (!matchingPreset) {
    return null
  }

  // 既に有効化済みか確認
  const existing = await db.query.credentialServices.findFirst({
    where: and(
      eq(credentialServices.organizationId, organizationId),
      eq(credentialServices.presetId, matchingPreset.id),
    ),
  })

  if (existing?.isActive) {
    return null
  }

  // 未有効化 or 無効化済みの再有効化は activatePreset に委譲
  // （location-config-service の autoActivateLocationForIntegration と同じ構造）
  return activatePreset(organizationId, matchingPreset.id, actor)
}
