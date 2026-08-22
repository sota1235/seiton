import { createId } from '@paralleldrive/cuid2'
import { and, eq, notLike } from 'drizzle-orm'
import {
  db,
  identityLocations,
  integrations,
  onepasswordSyncTargets,
  autoActivateForIntegration,
  resolveLocationType,
  LOCATION_TYPE_KEYS,
  ONEPASSWORD_SYNC_TARGET_MAX_ROWS,
} from '@seiton/db'
import { readOnePasswordCredential } from '@seiton/credentials-db/reader'
import {
  ONEPASSWORD_DEFAULT_SYNC_TAG,
  onepasswordTagMatches,
  onepasswordVaultItemUrl,
} from '@seiton/shared'
import {
  type OnePasswordClient,
  type OnePasswordItem,
  createOnePasswordClient,
  fetchOnePasswordVaults,
  fetchOnePasswordVaultItems,
} from './onepassword-fetch'
import { logScannerError } from './scanner-error'
import { escapeLikePattern, softDeleteMissingLocations } from './scan-helpers'

type DiscoveryResult = {
  items: OnePasswordItem[]
  /** Vault ID → Vault 名（表示用キャッシュの更新に使う） */
  vaultNameById: Map<string, string>
  /** items.list に成功した Vault。未検出（missing_since）の判定はここに限る */
  listedVaultIds: Set<string>
  /** items.list に失敗した Vault。soft-delete の対象から除外する */
  failedVaultIds: string[]
  vaultCount: number
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  credentialsCreated: number
}

/** varchar(200) の表示用キャッシュに収める（1Password 側の名称は上限が長い） */
function truncateName(value: string): string {
  return value.length > 200 ? value.slice(0, 200) : value
}

export async function discoverOnePasswordItems(client: OnePasswordClient): Promise<DiscoveryResult> {
  // Vault 一覧の取得失敗は throw してスキャン全体を失敗させる
  // （「Vault 0 件」と区別できず、soft-delete で既存 location が全削除されるため）
  const vaults = await fetchOnePasswordVaults(client)

  const vaultResults = await Promise.all(
    vaults.map(async (vault) => {
      // アイテムの取得失敗は「その Vault の状態が見えない」であって「アイテムが 0 件」
      // ではない。soft-delete・未検出判定の誤りを防ぐため区別して返す
      try {
        return {
          vault,
          items: await fetchOnePasswordVaultItems(client, vault.vaultId),
          failed: false,
        }
      } catch (err) {
        logScannerError(`fetching 1Password items for vault ${vault.vaultId}`, err)
        return { vault, items: [], failed: true }
      }
    }),
  )

  return {
    items: vaultResults.flatMap((r) => r.items),
    vaultNameById: new Map(vaults.map((v) => [v.vaultId, v.vaultName])),
    listedVaultIds: new Set(vaultResults.filter((r) => !r.failed).map((r) => r.vault.vaultId)),
    failedVaultIds: vaultResults.filter((r) => r.failed).map((r) => r.vault.vaultId),
    vaultCount: vaults.length,
  }
}

export async function scanOnePasswordIntegration(
  integrationId: string,
  organizationId: string,
): Promise<ScanResult> {
  const integration = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, integrationId),
      eq(integrations.organizationId, organizationId),
    ),
  })

  if (!integration) {
    throw new Error(`Integration ${integrationId} not found`)
  }

  if (integration.type !== 'onepassword') {
    throw new Error(`Integration ${integrationId} is not a 1Password integration`)
  }

  const dbCred = await readOnePasswordCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('1Password integration credential is not configured')
  }

  const config = (integration.config ?? {}) as Record<string, unknown>
  const syncTag =
    typeof config['onepasswordSyncTag'] === 'string' && config['onepasswordSyncTag'].trim() !== ''
      ? config['onepasswordSyncTag']
      : ONEPASSWORD_DEFAULT_SYNC_TAG
  const accountUrl =
    typeof config['onepasswordAccountUrl'] === 'string' && config['onepasswordAccountUrl'] !== ''
      ? config['onepasswordAccountUrl']
      : null

  // 1Password プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'onepassword', {
    actorType: 'system',
    actorId: null,
  })

  const vaultItemType = await resolveLocationType(
    organizationId,
    LOCATION_TYPE_KEYS.ONEPASSWORD_VAULT_ITEM,
  )
  if (!vaultItemType) {
    console.warn('[scanner] Location type "onepassword_vault_item" could not be resolved for this organization, skipping those locations')
  }

  console.log(`[scanner] Scanning 1Password integration: ${integration.displayName} (sync tag: ${syncTag})`)

  // クライアント初期化の失敗（トークン失効等）はそのまま throw
  const client = await createOnePasswordClient(dbCred.serviceAccountToken)
  const { items, vaultNameById, listedVaultIds, failedVaultIds, vaultCount } =
    await discoverOnePasswordItems(client)

  // 全 Vault でアイテム取得に失敗した場合は、個別 Vault の問題ではなく権限・トークン
  // そのものの可能性が高い。「成功・0 件」として進めると未検出判定と soft-delete が
  // 誤作動するため、スキャンを失敗させる
  if (vaultCount > 0 && failedVaultIds.length === vaultCount) {
    throw new Error(
      `1Password アイテムの取得が対象の全 Vault（${failedVaultIds.join(', ')}）で失敗しました。Service Account トークン・Vault の権限を確認してください`,
    )
  }
  if (failedVaultIds.length > 0) {
    console.warn(
      `[scanner] 1Password items fetch failed for vaults: ${failedVaultIds.join(', ')} — これらの Vault の既存 location は soft-delete の対象から除外します`,
    )
  }

  const foundById = new Map(items.map((item) => [item.itemId, item]))
  const taggedItems = items.filter((item) => onepasswordTagMatches(item.tags, syncTag))
  console.log(
    `[scanner] Discovered ${items.length} items in ${listedVaultIds.size} vaults (${taggedItems.length} tagged with "${syncTag}")`,
  )

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: taggedItems.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    const seenIdentifiers: string[] = []
    // スキャン全体で単一の時刻を使う。同一スキャンでタグ付き検出された行は
    // last_seen_at === last_tagged_at になり、警告判定（タグ外れ）が等値比較で成立する
    const now = new Date()

    const targets = await tx.query.onepasswordSyncTargets.findMany({
      where: and(
        eq(onepasswordSyncTargets.organizationId, organizationId),
        eq(onepasswordSyncTargets.integrationId, integrationId),
      ),
    })
    const targetByItemId = new Map(targets.map((target) => [target.itemId, target]))
    const taggedItemIds = new Set(taggedItems.map((item) => item.itemId))

    const resolveVaultName = (item: OnePasswordItem) =>
      truncateName(vaultNameById.get(item.vaultId) ?? item.vaultId)

    // 【候補の発見】タグ付きアイテム: 既存行はキャッシュ・検出時刻を更新、
    // 新規はオプトイン前の「同期候補（pending）」として登録する。承認までは Location を作らない
    let rowCount = targets.length
    let skippedCandidates = 0
    for (const item of taggedItems) {
      const target = targetByItemId.get(item.itemId)
      if (target) {
        await tx
          .update(onepasswordSyncTargets)
          .set({
            vaultId: item.vaultId,
            vaultName: resolveVaultName(item),
            itemTitle: truncateName(item.title),
            lastSeenAt: now,
            lastTaggedAt: now,
            missingSince: null,
            updatedAt: now,
          })
          .where(eq(onepasswordSyncTargets.id, target.id))
      } else if (rowCount < ONEPASSWORD_SYNC_TARGET_MAX_ROWS) {
        await tx.insert(onepasswordSyncTargets).values({
          id: createId(),
          organizationId,
          integrationId,
          vaultId: item.vaultId,
          vaultName: resolveVaultName(item),
          itemId: item.itemId,
          itemTitle: truncateName(item.title),
          status: 'pending',
          firstDetectedAt: now,
          lastSeenAt: now,
          lastTaggedAt: now,
        })
        rowCount++
      } else {
        skippedCandidates++
      }
    }
    if (skippedCandidates > 0) {
      console.warn(
        `[scanner] 1Password sync target rows reached the limit (${ONEPASSWORD_SYNC_TARGET_MAX_ROWS}) — ${skippedCandidates} 件のタグ付きアイテムを候補として登録できませんでした。不要な候補・却下済みの行を削除してください`,
      )
    }

    // 【既存行の状態更新】タグなしで見つかった行は検出時刻のみ更新（タグ外れは警告表示に
    // 留め、Location は削除しない）。見つからなかった行は、Vault の取得に成功している
    // 場合に限り missing_since を立てる（取得に失敗した Vault は「見えなかっただけ」）
    for (const target of targets) {
      if (taggedItemIds.has(target.itemId)) continue // タグ付き検出で処理済み
      const item = foundById.get(target.itemId)
      if (item) {
        await tx
          .update(onepasswordSyncTargets)
          .set({
            vaultId: item.vaultId,
            vaultName: resolveVaultName(item),
            itemTitle: truncateName(item.title),
            lastSeenAt: now,
            missingSince: null,
            updatedAt: now,
          })
          .where(eq(onepasswordSyncTargets.id, target.id))
      } else if (listedVaultIds.has(target.vaultId) && !target.missingSince) {
        await tx
          .update(onepasswordSyncTargets)
          .set({ missingSince: now, updatedAt: now })
          .where(eq(onepasswordSyncTargets.id, target.id))
      }
    }

    // 【Location の upsert】承認済み（approved）かつ検出されたアイテムのみ。
    // 1Password のアイテムは「他サービスの NHI の置き場」であり Location のみ登録する
    // （identity_credentials は作成しない。spec-integration-1password.md §6.4）
    for (const target of targets) {
      if (target.status !== 'approved') continue
      const item = foundById.get(target.itemId)
      if (!item) continue

      const identifier = `onepassword_vault_item:${item.vaultId}:${item.itemId}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      if (!vaultItemType) continue

      const vaultName = resolveVaultName(item)
      const path = `${vaultName}/${truncateName(item.title)}`
      // アカウント URL は任意設定のため、未設定なら null（リンクなし）
      const configUrl = accountUrl
        ? onepasswordVaultItemUrl(accountUrl, item.vaultId, item.itemId)
        : null
      const rawMetadata = {
        vaultId: item.vaultId,
        itemId: item.itemId,
        category: item.category,
        tags: item.tags,
        websites: item.websites,
        itemCreatedAt: item.createdAt,
        itemUpdatedAt: item.updatedAt,
      }

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.typeId, vaultItemType.typeId),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          serviceId: vaultItemType.serviceId,
          typeId: vaultItemType.typeId,
          identifier,
          path,
          configUrl,
          rawMetadata,
          firstDetectedAt: now,
          lastSeenAt: now,
        })
        result.created++
      } else {
        // タイトル・タグは 1Password 側で変わり得るため、既存レコードもスキャンのたびに上書きする
        await tx
          .update(identityLocations)
          .set({
            lastSeenAt: now,
            path,
            configUrl,
            rawMetadata,
            deletedAt: null,
            updatedAt: now,
          })
          .where(eq(identityLocations.id, existing.id))
        result.updated++
      }
    }

    // soft-delete: 今回検出されなかった location を削除する。承認済みアイテムの選択解除
    // （dismissed 化）や 1Password 側での削除・アーカイブはここで削除済みになる。
    // ただし取得に失敗した Vault・見えなくなった Vault の location は「見えなかっただけ」の
    // 可能性があるため対象から除外する（identifier は onepassword_vault_item:{vaultId}:{itemId} 形式）
    const unlistedVaultIds = new Set<string>(failedVaultIds)
    for (const target of targets) {
      if (!listedVaultIds.has(target.vaultId)) unlistedVaultIds.add(target.vaultId)
    }
    const excludeUnlistedVaults = [...unlistedVaultIds].map((vaultId) =>
      notLike(identityLocations.identifier, `onepassword_vault_item:${escapeLikePattern(vaultId)}:%`),
    )

    result.deleted = await softDeleteMissingLocations(tx, {
      integrationId,
      seenIdentifiers,
      excludeConditions: excludeUnlistedVaults,
    })

    return result
  })
}
