import { createId } from '@paralleldrive/cuid2'
import { and, eq, notLike } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, integrations, resolveServiceKeyType, autoActivateForIntegration, resolveLocationType, LOCATION_TYPE_KEYS } from '@seiton/db'
import { readCloudflareCredential } from '@seiton/credentials-db/reader'
import { cloudflareApiTokensUrl, toCredentialName } from '@seiton/shared'
import {
  type DiscoveredCloudflareAccountToken,
  type DiscoveredWorkersSecret,
  fetchAccountApiTokens,
  fetchSelfTokenId,
  fetchWorkersScripts,
  fetchWorkersScriptSecrets,
} from './cloudflare-fetch'
import { buildLocationConfigUrl } from './location-config-url'
import type { ScanSummaryItem } from '@seiton/shared'
import { logScannerError } from './scanner-error'
import { escapeLikePattern, scannedDetailsChanged, softDeleteMissingLocations, syncCredentialPresence } from './scan-helpers'
import type { ScanLogCollector } from './scan-log-collector'

type DiscoveryResult = {
  secrets: DiscoveredWorkersSecret[]
  accountTokens: DiscoveredCloudflareAccountToken[]
  /** スキャンに使っているトークン自身の ID（特定できなければ null） */
  selfTokenId: string | null
  /** シークレットの取得に失敗したスクリプト。soft-delete の対象から除外する */
  secretFetchFailedScriptNames: string[]
  /** Workers スクリプトの総数（全滅判定に使う） */
  scriptCount: number
  /** Account API Token 一覧の取得に失敗した。true ならトークンの消失判定を行わない */
  accountTokenFetchFailed: boolean
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  credentialsCreated: number
  /** リソース種別ごとの内訳（scan_logs.summary に記録される） */
  summary?: ScanSummaryItem[]
}

export async function discoverCloudflareResources(
  apiToken: string,
  accountId: string,
  collector?: ScanLogCollector,
): Promise<DiscoveryResult> {
  // トークン列挙・verify はスクリプト / シークレット取得と独立なので並行で開始する
  // （どちらの関数もエラーを内部で処理して reject しないため、await を遅らせても安全）
  let accountTokenFetchFailed = false
  const tokensPromise = Promise.all([
    fetchAccountApiTokens(apiToken, accountId, () => { accountTokenFetchFailed = true }),
    fetchSelfTokenId(apiToken, accountId),
  ])

  // スクリプト一覧の取得失敗は throw してスキャン全体を失敗させる
  // （「スクリプト 0 件」と区別できず、soft-delete で既存 location が全削除されるため）
  const scripts = await fetchWorkersScripts(apiToken, accountId)

  const scriptResults = await Promise.all(
    scripts.map(async (script) => {
      // シークレットの取得失敗は「そのスクリプトの状態が見えない」であって
      // 「シークレットが 0 件」ではない。soft-delete の誤削除を防ぐため区別して返す
      try {
        return {
          scriptName: script.scriptName,
          secrets: await fetchWorkersScriptSecrets(apiToken, accountId, script.scriptName),
          failed: false,
        }
      } catch (err) {
        logScannerError(`fetching Workers secrets for script ${script.scriptName}`, err, collector)
        return { scriptName: script.scriptName, secrets: [], failed: true }
      }
    }),
  )

  const [accountTokens, selfTokenId] = await tokensPromise

  return {
    secrets: scriptResults.flatMap((r) => r.secrets),
    accountTokens,
    selfTokenId,
    secretFetchFailedScriptNames: scriptResults.filter((r) => r.failed).map((r) => r.scriptName),
    accountTokenFetchFailed,
    scriptCount: scripts.length,
  }
}

export async function scanCloudflareIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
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

  if (integration.type !== 'cloudflare') {
    throw new Error(`Integration ${integrationId} is not a Cloudflare integration`)
  }

  const dbCred = await readCloudflareCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('Cloudflare integration credential is not configured')
  }
  const { apiToken, accountId } = dbCred
  if (!accountId) {
    throw new Error('Cloudflare account ID is not configured')
  }

  // Cloudflare プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'cloudflare', {
    actorType: 'system',
    actorId: null,
  })

  // Workers Secret location のタイプを組織の serviceId / typeId に解決する
  const workersSecretType = await resolveLocationType(organizationId, LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET)
  if (!workersSecretType) {
    collector.warn('Location タイプ「cloudflare_workers_secret」を解決できないため、該当する Location をスキップします', { locationType: LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET })
  }

  collector.info(`Cloudflare インテグレーション「${integration.displayName}」をスキャンします（アカウント: ${accountId}）`)
  const { secrets: discovered, accountTokens, selfTokenId, secretFetchFailedScriptNames, scriptCount, accountTokenFetchFailed } =
    await discoverCloudflareResources(apiToken, accountId, collector)

  // 全スクリプトでシークレット取得に失敗した場合は、個別スクリプトの問題ではなく
  // 権限そのもの（Workers Scripts Read の欠落・トークン失効等）の可能性が高い。
  // 「成功・0 件」として soft-delete に進むとインベントリが全削除されるため、スキャンを失敗させる
  if (scriptCount > 0 && secretFetchFailedScriptNames.length === scriptCount) {
    throw new Error(
      `Workers シークレットの取得が対象の全スクリプト（${secretFetchFailedScriptNames.join(', ')}）で失敗しました。認証情報・権限を確認してください`,
    )
  }
  if (secretFetchFailedScriptNames.length > 0) {
    collector.warn(
      `スクリプト ${secretFetchFailedScriptNames.join(', ')} の Workers シークレット取得に失敗しました（これらのスクリプトの既存 Location は削除判定から除外）`,
      { scriptNames: secretFetchFailedScriptNames },
    )
  }

  // スキャンに使っているトークン自身はセルフインベントリの管理 Credential として
  // 登録済みのため、列挙結果から除外する（同じトークンの二重登録を防ぐ）。
  // verify で自身の ID を特定できなかった回は、どれが自分か判別できないまま登録すると
  // 預けたトークンが二重登録され、Credential は作成専用のため恒久化してしまう。
  // その回のトークン Credential 作成は見送り、次回スキャンに委ねる
  const selfTokenUnresolved = selfTokenId === null && accountTokens.length > 0
  if (selfTokenUnresolved) {
    collector.warn('スキャンに使用しているトークン自身を特定できなかったため、管理 Credential の二重登録を避けるべく今回の Account API Token の Credential 作成をスキップします')
  }
  const discoveredTokens = selfTokenUnresolved
    ? []
    : accountTokens.filter((token) => token.tokenId !== selfTokenId)
  collector.info(`Workers シークレット ${discovered.length} 件（スクリプト ${scriptCount} 件）・Account API Token ${discoveredTokens.length} 件を検出しました（自身のトークン ${accountTokens.length - discoveredTokens.length} 件を除外）`)

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length + discoveredTokens.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    const seenIdentifiers: string[] = []

    // Workers シークレット処理
    for (const secret of discovered) {
      const identifier = `cloudflare_workers_secret:${accountId}:${secret.scriptName}:${secret.secretName}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      if (!workersSecretType) continue

      const path = `${accountId}/${secret.scriptName}/${secret.secretName}`
      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET, path)

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.typeId, workersSecretType.typeId),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          serviceId: workersSecretType.serviceId,
          typeId: workersSecretType.typeId,
          identifier,
          path,
          configUrl,
          rawMetadata: secret.rawMetadata,
          firstDetectedAt: new Date(),
          lastSeenAt: new Date(),
        })
        result.created++
      } else {
        await tx
          .update(identityLocations)
          .set({
            lastSeenAt: new Date(),
            configUrl,
            rawMetadata: secret.rawMetadata,
            archivedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(identityLocations.id, existing.id))
        result.updated++
      }
    }

    // Account API Token 処理: Credential のみ作成（location は作成しない。トークンの実態が
    // どこに保管されているかはスキャナーでは特定できないため）
    // NOTE: トークンの Credential は soft-delete の対象外。Cloudflare 側でトークンが削除された
    // ことを検知しても Credential の削除判断はユーザーが行うべきため、スキャナーでは作成のみ行う
    const cfTokenResolved = await resolveServiceKeyType(organizationId, 'Cloudflare', 'Account API Token')

    // 発行元に存在すると確認できた Credential の id（存在の同期に使う）
    const seenTokenCredentialIds: string[] = []

    if (cfTokenResolved) {
      for (const token of discoveredTokens) {
        // トークン ID は Cloudflare ダッシュボードでも公開表示される識別子であり、シークレット値ではないため全体を格納する
        const identifierHint = token.tokenId
        const existingCredential = await tx.query.identityCredentials.findFirst({
          where: and(
            eq(identityCredentials.organizationId, organizationId),
            eq(identityCredentials.keyTypeId, cfTokenResolved.keyTypeId),
            eq(identityCredentials.identifierHint, identifierHint),
          ),
        })
        if (existingCredential) seenTokenCredentialIds.push(existingCredential.id)

        const newPermissions = {
          source: 'scanner',
          summary: 'account-api-token',
          details: {
            status: token.status,
            expiresOn: token.rawMetadata['expiresOn'] ?? null,
            lastUsedOn: token.rawMetadata['lastUsedOn'] ?? null,
            permissionGroups: token.rawMetadata['permissionGroups'] ?? [],
          },
        }

        const configUrl = cloudflareApiTokensUrl(accountId)

        if (!existingCredential) {
          const credentialId = createId()
          seenTokenCredentialIds.push(credentialId)
          await tx.insert(identityCredentials).values({
            id: credentialId,
            organizationId,
            serviceId: cfTokenResolved.serviceId,
            keyTypeId: cfTokenResolved.keyTypeId,
            // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
            name: toCredentialName(token.name ?? token.tokenId),
            purpose: `Cloudflare Account API Token: ${token.name ?? token.tokenId}`,
            permissions: newPermissions,
            sensitivityLevel: 'high',
            identifierHint,
            configUrl,
            enrichmentSource: 'scanner',
            enrichedBy: null,
          })
          result.credentialsCreated++
        } else {
          // ステータス・権限に変更があれば上書き。configUrl が未設定ならバックフィル
          const permissionsChanged = scannedDetailsChanged(existingCredential.permissions, newPermissions.details)
          const needsConfigUrlBackfill = !existingCredential.configUrl

          if (permissionsChanged || needsConfigUrlBackfill) {
            await tx
              .update(identityCredentials)
              .set({
                ...(permissionsChanged ? { permissions: newPermissions } : {}),
                ...(needsConfigUrlBackfill ? { configUrl } : {}),
                updatedAt: new Date(),
              })
              .where(eq(identityCredentials.id, existingCredential.id))
          }
        }
      }

      // Account API Token の存在の同期（spec-inventory-lifecycle.md §6.1）。
      // 一覧取得の失敗時と、自身のトークンを特定できず作成を見送った回は「消えた」判定を行わない
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: cfTokenResolved.keyTypeId,
        seenCredentialIds: seenTokenCredentialIds,
        complete: !accountTokenFetchFailed && !selfTokenUnresolved,
      })
    } else {
      collector.warn('Cloudflare サービスが有効化されていないため、Account API Token の Credential 作成をスキップします')
    }

    // soft-delete: 今回検出されなかった location を削除する。
    // ただしシークレット取得に失敗したスクリプトの location は「見えなかっただけ」の
    // 可能性があるため対象から除外する（identifier は cloudflare_workers_secret:{accountId}:{scriptName}:{name} 形式。
    // スクリプト名は _ を含み得るため LIKE メタ文字をエスケープする）
    const excludeFailedScripts = secretFetchFailedScriptNames.map((scriptName) =>
      notLike(
        identityLocations.identifier,
        `cloudflare_workers_secret:${escapeLikePattern(accountId)}:${escapeLikePattern(scriptName)}:%`,
      ),
    )

    result.deleted = await softDeleteMissingLocations(tx, {
      integrationId,
      seenIdentifiers,
      excludeConditions: excludeFailedScripts,
    })

    result.summary = [
      {
        resource: 'cloudflare_workers_secrets',
        found: discovered.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
      {
        resource: 'cloudflare_account_api_tokens',
        found: discoveredTokens.length,
        credentialsCreated: result.credentialsCreated,
      },
    ]

    return result
  })
}
