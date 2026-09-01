import { createId } from '@paralleldrive/cuid2'
import { inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '../index'
import { servicePresets } from '../schema/service-presets'
import { credentialKeyTypePresets } from '../schema/credential-key-type-presets'
import { locationTypePresets } from '../schema/location-type-presets'
import { services } from '../schema/services'
import { credentialKeyTypes } from '../schema/credential-key-types'
import { locationTypes } from '../schema/location-types'
import { PRESET_SERVICES } from './service-presets-catalog'
import { computeMissingPresetTypes } from './distribute-types'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export async function seedServicePresets(): Promise<void> {
  console.log('[seed] Seeding service presets...')

  // 全体を 1 トランザクションで囲み、部分適用（キータイプ 0 件のサービスプリセット等）が
  // 中断時に見える状態で残らないようにする
  await db.transaction(async (tx) => {
    // 1. サービスプリセットを一括 upsert。
    //    seed が正本のため、既存行も表示順・アイコン・integrationType を seed の値へ収束させる
    const serviceRows = await tx
      .insert(servicePresets)
      .values(
        PRESET_SERVICES.map((s) => ({
          id: createId(),
          name: s.name,
          iconUrl: s.iconUrl ?? null,
          integrationType: s.integrationType ?? null,
          displayOrder: s.displayOrder,
        })),
      )
      .onConflictDoUpdate({
        target: servicePresets.name,
        set: {
          iconUrl: sql`excluded.icon_url`,
          integrationType: sql`excluded.integration_type`,
          displayOrder: sql`excluded.display_order`,
          updatedAt: new Date(),
        },
      })
      .returning({ id: servicePresets.id, name: servicePresets.name })

    const presetIdByName = new Map(serviceRows.map((r) => [r.name, r.id]))

    // 2. キータイププリセットを一括 upsert。
    //    conflict target を (servicePresetId, name) に限定し、想定外の unique 違反は
    //    握りつぶさずエラーとして顕在化させる
    const keyTypeRows = PRESET_SERVICES.flatMap((s) =>
      s.keyTypes.map((kt) => ({
        id: createId(),
        servicePresetId: presetIdByName.get(s.name)!,
        name: kt.name,
        displayOrder: kt.displayOrder,
        revocationGuideUrl: kt.revocationGuideUrl ?? null,
        revocationGuideText: kt.revocationGuideText ?? null,
      })),
    )
    if (keyTypeRows.length > 0) {
      await tx
        .insert(credentialKeyTypePresets)
        .values(keyTypeRows)
        .onConflictDoUpdate({
          target: [credentialKeyTypePresets.servicePresetId, credentialKeyTypePresets.name],
          set: {
            displayOrder: sql`excluded.display_order`,
            revocationGuideUrl: sql`excluded.revocation_guide_url`,
            revocationGuideText: sql`excluded.revocation_guide_text`,
            updatedAt: new Date(),
          },
        })
    }

    // 3. ロケーションタイププリセットを一括 upsert。
    //    key はグローバル unique のため、別サービスとの key 重複はここで unique 違反として
    //    失敗する（旧実装の無指定 onConflictDoNothing は黙ってスキップしていた）
    const locationTypeRows = PRESET_SERVICES.flatMap((s) =>
      s.locationTypes.map((lt) => ({
        id: createId(),
        servicePresetId: presetIdByName.get(s.name)!,
        name: lt.name,
        key: lt.key,
        displayOrder: lt.displayOrder,
      })),
    )
    if (locationTypeRows.length > 0) {
      await tx
        .insert(locationTypePresets)
        .values(locationTypeRows)
        .onConflictDoUpdate({
          target: [locationTypePresets.servicePresetId, locationTypePresets.name],
          set: {
            key: sql`excluded.key`,
            displayOrder: sql`excluded.display_order`,
            updatedAt: new Date(),
          },
        })
    }

    // 4. プリセット由来の組織サービスへ、後から追加されたタイプを配布する。
    //    activatePreset のコピーは有効化時点のスナップショットであり、有効化済み
    //    サービスの自己修復パス（syncMissingPresetTypes）は integrationType を持つ
    //    サービスのスキャン時にしか通らないため、Slack 等はここで補充しないと
    //    既存組織に新タイプが永久に配布されない（0018 step 2 と同じ規則の恒久版）
    await distributeNewPresetTypes(tx)
  })

  console.log('[seed] Service presets seeded.')
}

async function distributeNewPresetTypes(tx: Tx): Promise<void> {
  const orgServices = await tx
    .select({ id: services.id, presetId: services.presetId })
    .from(services)
    .where(isNotNull(services.presetId))
  if (orgServices.length === 0) return

  const serviceIds = orgServices.map((s) => s.id)

  // プリセットテーブルは全件でも数十行のため一括で読む
  const presetKeyTypes = await tx
    .select({
      id: credentialKeyTypePresets.id,
      servicePresetId: credentialKeyTypePresets.servicePresetId,
      name: credentialKeyTypePresets.name,
    })
    .from(credentialKeyTypePresets)
  const presetLocTypes = await tx
    .select({
      id: locationTypePresets.id,
      servicePresetId: locationTypePresets.servicePresetId,
      name: locationTypePresets.name,
      key: locationTypePresets.key,
    })
    .from(locationTypePresets)
  const existingKeyTypes = await tx
    .select({
      serviceId: credentialKeyTypes.serviceId,
      presetId: credentialKeyTypes.presetId,
      name: credentialKeyTypes.name,
    })
    .from(credentialKeyTypes)
    .where(inArray(credentialKeyTypes.serviceId, serviceIds))
  const existingLocTypes = await tx
    .select({
      serviceId: locationTypes.serviceId,
      presetId: locationTypes.presetId,
      name: locationTypes.name,
    })
    .from(locationTypes)
    .where(inArray(locationTypes.serviceId, serviceIds))

  const groupBy = <T,>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> => {
    const map = new Map<string, T[]>()
    for (const row of rows) {
      const key = keyOf(row)
      const list = map.get(key)
      if (list) list.push(row)
      else map.set(key, [row])
    }
    return map
  }

  const presetKeyTypesByPreset = groupBy(presetKeyTypes, (r) => r.servicePresetId)
  const presetLocTypesByPreset = groupBy(presetLocTypes, (r) => r.servicePresetId)
  const existingKeyTypesByService = groupBy(existingKeyTypes, (r) => r.serviceId)
  const existingLocTypesByService = groupBy(existingLocTypes, (r) => r.serviceId)

  const missingKeyTypeRows: (typeof credentialKeyTypes.$inferInsert)[] = []
  const missingLocTypeRows: (typeof locationTypes.$inferInsert)[] = []
  for (const svc of orgServices) {
    const missingKeyTypes = computeMissingPresetTypes(
      presetKeyTypesByPreset.get(svc.presetId!) ?? [],
      existingKeyTypesByService.get(svc.id) ?? [],
    )
    for (const tp of missingKeyTypes) {
      missingKeyTypeRows.push({ id: createId(), serviceId: svc.id, presetId: tp.id, name: tp.name })
    }
    const missingLocTypes = computeMissingPresetTypes(
      presetLocTypesByPreset.get(svc.presetId!) ?? [],
      existingLocTypesByService.get(svc.id) ?? [],
    )
    for (const tp of missingLocTypes) {
      missingLocTypeRows.push({
        id: createId(),
        serviceId: svc.id,
        presetId: tp.id,
        name: tp.name,
        key: tp.key,
      })
    }
  }

  if (missingKeyTypeRows.length > 0) {
    // 同名カスタムタイプとの同時作成競合のみ冪等にスキップ
    await tx
      .insert(credentialKeyTypes)
      .values(missingKeyTypeRows)
      .onConflictDoNothing({ target: [credentialKeyTypes.serviceId, credentialKeyTypes.name] })
    console.log(`[seed] Distributed ${missingKeyTypeRows.length} key type(s) to activated services.`)
  }
  if (missingLocTypeRows.length > 0) {
    await tx
      .insert(locationTypes)
      .values(missingLocTypeRows)
      .onConflictDoNothing({ target: [locationTypes.serviceId, locationTypes.name] })
    console.log(`[seed] Distributed ${missingLocTypeRows.length} location type(s) to activated services.`)
  }
}
