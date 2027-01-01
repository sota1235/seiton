import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, notLike } from 'drizzle-orm'
import {
  db,
  identityLocations,
  onepasswordSyncTargets,
  autoActivateForIntegration,
  resolveLocationType,
  LOCATION_TYPE_KEYS,
  ONEPASSWORD_SYNC_TARGET_MAX_ROWS,
} from '@seiton/db'
import { readOnePasswordCredential } from '@seiton/credentials-db/reader'
import {
  LOCATION_NAME_MAX_LENGTH,
  ONEPASSWORD_DEFAULT_SYNC_TAG,
  normalizeOnePasswordAccountUrl,
  normalizeOnePasswordSyncTag,
  onepasswordTagMatches,
  onepasswordVaultItemUrl,
  ownerLabelKeysFromConfig,
  ownerLabelsFromTags,
} from '@seiton/shared'
import { onepasswordAccountUrlFromToken } from '@seiton/shared/onepassword-service-account-token'
import {
  type OnePasswordClient,
  type OnePasswordItem,
  createOnePasswordClient,
  fetchOnePasswordVaults,
  fetchOnePasswordVaultItems,
} from './onepassword-fetch'
import { applyOwnerLabels, loadOwnerDirectory } from './location-owners'
import { mapWithConcurrency } from './concurrency'
import type { ScanLogCollector } from './scan-log-collector'
import { logScannerError } from './scanner-error'
import {
  escapeLikePattern,
  softDeleteMissingLocations,
  loadIntegrationOfType,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
} from './scan-helpers'

/**
 * Vault ごとの items.list の並列数。1Password Service Account にはプラン別の
 * レート制限があり、無制限の並列はスロットリングされた Vault が「取得失敗」扱いに
 * なってスキャン結果が静かに劣化するため絞る（aws.ts の IAM と同じ理由）
 */
const ONEPASSWORD_VAULT_CONCURRENCY = 5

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

type ScanResult = BaseScanResult & { credentialsCreated: number }

/** varchar(200) の表示用キャッシュに収める（1Password 側の名称は上限が長い） */
function truncateName(value: string): string {
  return value.slice(0, 200)
}

/**
 * Location の名前の既定値。識別子は ID の羅列で見分けられないため、パスを名前にする。
 * 人が編集した名前と比べるので、画面からの入力と同じく前後の空白を落とす。
 * varchar の上限は文字単位なので、サロゲートペアの途中で切らない
 */
function defaultLocationName(path: string): string {
  return [...path.trim()].slice(0, LOCATION_NAME_MAX_LENGTH).join('').trim()
}

/** エラーメッセージ用の ID 列挙。varchar(2000) の scan_logs / lastError に収まるよう切り詰める */
function summarizeVaultIds(ids: string[]): string {
  const MAX_LISTED = 10
  if (ids.length <= MAX_LISTED) return ids.join(', ')
  return `${ids.slice(0, MAX_LISTED).join(', ')} 他 ${ids.length - MAX_LISTED} 件`
}

export async function discoverOnePasswordItems(
  client: OnePasswordClient,
  collector?: ScanLogCollector,
): Promise<DiscoveryResult> {
  // Vault 一覧の取得失敗は throw してスキャン全体を失敗させる
  // （「Vault 0 件」と区別できず、soft-delete で既存 location が全削除されるため）
  const vaults = await fetchOnePasswordVaults(client)

  const vaultResults = await mapWithConcurrency(
    vaults,
    ONEPASSWORD_VAULT_CONCURRENCY,
    async (vault) => {
      // アイテムの取得失敗は「その Vault の状態が見えない」であって「アイテムが 0 件」
      // ではない。soft-delete・未検出判定の誤りを防ぐため区別して返す
      try {
        return {
          vault,
          items: await fetchOnePasswordVaultItems(client, vault.vaultId),
          failed: false,
        }
      } catch (err) {
        logScannerError(`fetching 1Password items for vault ${vault.vaultId}`, err, collector)
        return { vault, items: [], failed: true }
      }
    },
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
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'onepassword', label: 'a 1Password' })

  const dbCred = await readOnePasswordCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('1Password integration credential is not configured')
  }

  // 通常は web 側で正規化済みの値が入っているが、経路を問わず同じ解釈になるよう
  // shared の正規化ヘルパーを通す（正規化できない値は既定値 / null に落とす）
  const config = (integration.config ?? {}) as Record<string, unknown>
  const syncTag =
    (typeof config['onepasswordSyncTag'] === 'string'
      ? normalizeOnePasswordSyncTag(config['onepasswordSyncTag'])
      : null) ?? ONEPASSWORD_DEFAULT_SYNC_TAG
  // アカウント URL が未設定でも、アイテムへのリンクを作れるようトークンから補う
  const accountUrl =
    (typeof config['onepasswordAccountUrl'] === 'string'
      ? normalizeOnePasswordAccountUrl(config['onepasswordAccountUrl'])
      : null) ?? onepasswordAccountUrlFromToken(dbCred.serviceAccountToken)

  // 1Password プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'onepassword', SYSTEM_ACTOR)

  const vaultItemType = await resolveLocationType(
    organizationId,
    LOCATION_TYPE_KEYS.ONEPASSWORD_VAULT_ITEM,
  )
  if (!vaultItemType) {
    collector.warn('Location タイプ「onepassword_vault_item」を解決できないため、該当する Location をスキップします', { locationType: LOCATION_TYPE_KEYS.ONEPASSWORD_VAULT_ITEM })
  }

  collector.info(`1Password インテグレーション「${integration.displayName}」をスキャンします（同期タグ: ${syncTag}）`)

  // クライアント初期化の失敗（トークン失効等）はそのまま throw
  const client = await createOnePasswordClient(dbCred.serviceAccountToken)
  const { items, vaultNameById, listedVaultIds, failedVaultIds, vaultCount } =
    await discoverOnePasswordItems(client, collector)

  // 全 Vault でアイテム取得に失敗した場合は、個別 Vault の問題ではなく権限・トークン
  // そのものの可能性が高い。「成功・0 件」として進めると未検出判定と soft-delete が
  // 誤作動するため、スキャンを失敗させる
  if (vaultCount > 0 && failedVaultIds.length === vaultCount) {
    throw new Error(
      `1Password アイテムの取得が対象の全 Vault（${summarizeVaultIds(failedVaultIds)}）で失敗しました。Service Account トークン・Vault の権限を確認してください`,
    )
  }
  if (failedVaultIds.length > 0) {
    collector.warn(
      `一部の Vault（${summarizeVaultIds(failedVaultIds)}）でアイテムの取得に失敗しました。これらの Vault の既存 Location は削除の対象から除外します`,
      { failedVaultCount: failedVaultIds.length },
    )
  }

  const foundById = new Map(items.map((item) => [item.itemId, item]))
  const taggedItems = items.filter((item) => onepasswordTagMatches(item.tags, syncTag))
  collector.info(
    `${listedVaultIds.size} 個の Vault からアイテム ${items.length} 件を検出しました（同期タグ「${syncTag}」付き: ${taggedItems.length} 件）`,
  )

  const ownerLabelKeys = ownerLabelKeysFromConfig(config)

  return db.transaction(async (tx) => {
    const ownerDirectory = await loadOwnerDirectory(tx, organizationId, ownerLabelKeys)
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

    // 【既存行の状態更新】検出されたアイテムはキャッシュ・検出時刻を更新する。
    // タグなしで見つかった行は last_tagged_at を更新しない（タグ外れは警告表示に留め、
    // Location は削除しない）。見つからなかった行は、Vault の取得に成功している場合に
    // 限り missing_since を立てる（取得に失敗した Vault は「見えなかっただけ」）
    const missingIds: string[] = []
    for (const target of targets) {
      const item = foundById.get(target.itemId)
      if (item) {
        await tx
          .update(onepasswordSyncTargets)
          .set({
            vaultId: item.vaultId,
            vaultName: resolveVaultName(item),
            itemTitle: truncateName(item.title),
            lastSeenAt: now,
            ...(taggedItemIds.has(target.itemId) ? { lastTaggedAt: now } : {}),
            missingSince: null,
            updatedAt: now,
          })
          .where(eq(onepasswordSyncTargets.id, target.id))
      } else if (listedVaultIds.has(target.vaultId) && !target.missingSince) {
        missingIds.push(target.id)
      }
    }
    if (missingIds.length > 0) {
      // SET 句が全行同一のため 1 文にまとめる
      await tx
        .update(onepasswordSyncTargets)
        .set({ missingSince: now, updatedAt: now })
        .where(inArray(onepasswordSyncTargets.id, missingIds))
    }

    // 【候補の発見】タグ付きの新規アイテムをオプトイン前の「同期候補（pending）」として
    // 一括登録する。承認までは Location を作らない
    let rowCount = targets.length
    const candidateRows: (typeof onepasswordSyncTargets.$inferInsert)[] = []
    let skippedCandidates = 0
    for (const item of taggedItems) {
      if (targetByItemId.has(item.itemId)) continue // 既存行は上で更新済み
      if (rowCount < ONEPASSWORD_SYNC_TARGET_MAX_ROWS) {
        candidateRows.push({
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
    if (candidateRows.length > 0) {
      await tx.insert(onepasswordSyncTargets).values(candidateRows)
    }
    if (skippedCandidates > 0) {
      collector.warn(
        `同期対象の行数が上限（${ONEPASSWORD_SYNC_TARGET_MAX_ROWS} 件）に達したため、${skippedCandidates} 件のタグ付きアイテムを候補として登録できませんでした。不要な候補・却下済みの行を削除してください`,
        { skippedCandidates },
      )
    }

    // 【Location の upsert】承認済み（approved）かつ検出されたアイテムのみ。
    // 1Password のアイテムは「他サービスの NHI の置き場」であり Location のみ登録する
    // （identity_credentials は作成しない。spec-integration-1password.md §6.4）。
    // 既存 location は 1 クエリでロードして N+1 を避ける
    const approvedFound = targets.flatMap((target) => {
      if (target.status !== 'approved') return []
      const item = foundById.get(target.itemId)
      return item ? [item] : []
    })
    for (const item of approvedFound) {
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(`onepassword_vault_item:${item.vaultId}:${item.itemId}`)
    }

    if (vaultItemType && approvedFound.length > 0) {
      const existingLocations = await tx.query.identityLocations.findMany({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.typeId, vaultItemType.typeId),
        ),
      })
      const existingByIdentifier = new Map(existingLocations.map((row) => [row.identifier, row]))

      const newLocationRows: (typeof identityLocations.$inferInsert)[] = []
      for (const item of approvedFound) {
        const identifier = `onepassword_vault_item:${item.vaultId}:${item.itemId}`
        const vaultName = resolveVaultName(item)
        const path = `${vaultName}/${truncateName(item.title)}`
        // 設定からもトークンからもアカウント URL が分からなければ null（リンクなし）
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

        const existing = existingByIdentifier.get(identifier)
        if (!existing) {
          newLocationRows.push({
            id: createId(),
            organizationId,
            integrationId,
            serviceId: vaultItemType.serviceId,
            typeId: vaultItemType.typeId,
            name: defaultLocationName(path),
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
          // 名前は人も編集できる。前回のパスのままなら追随させ、変えられていれば残す
          const isDefaultName = existing.name === null || existing.name === defaultLocationName(existing.path)
          await tx
            .update(identityLocations)
            .set({
              lastSeenAt: now,
              ...(isDefaultName ? { name: defaultLocationName(path) } : {}),
              path,
              configUrl,
              rawMetadata,
              archivedAt: null,
              updatedAt: now,
            })
            .where(eq(identityLocations.id, existing.id))
          result.updated++
        }
      }
      if (newLocationRows.length > 0) {
        await tx.insert(identityLocations).values(newLocationRows)
      }

      await applyOwnerLabels(tx, collector, {
        organizationId,
        integrationId,
        keys: ownerLabelKeys,
        directory: ownerDirectory,
        labelsByIdentifier: new Map(
          approvedFound.map((item) => [
            `onepassword_vault_item:${item.vaultId}:${item.itemId}`,
            ownerLabelsFromTags(item.tags, ownerLabelKeys),
          ]),
        ),
      })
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

    result.summary = [
      {
        resource: 'onepassword_vault_items',
        found: taggedItems.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
    ]

    return result
  })
}
