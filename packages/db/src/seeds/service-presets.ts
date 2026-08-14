import { createId } from '@paralleldrive/cuid2'
import { sql } from 'drizzle-orm'
import { db } from '../index'
import { servicePresets } from '../schema/service-presets'
import { credentialKeyTypePresets } from '../schema/credential-key-type-presets'
import { locationTypePresets } from '../schema/location-type-presets'
import { PRESET_SERVICES } from './service-presets-catalog'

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
  })

  console.log('[seed] Service presets seeded.')
}
