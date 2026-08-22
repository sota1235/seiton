import { App } from '@octokit/app'
import { Octokit } from '@octokit/core'
import { throttling } from '@octokit/plugin-throttling'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, integrations, resolveServiceKeyType, autoActivateForIntegration, resolveLocationType } from '@seiton/db'
import { readGitHubCredential } from '@seiton/credentials-db/reader'
import { normalizeGitHubAppPrivateKey } from '@seiton/shared/github-private-key'
import type { ScanSummaryItem } from '@seiton/shared'
import {
  type DiscoveredSecret,
  type DiscoveredDeployKey,
  type RepoInfo,
  fetchOrgSecrets,
  fetchRepoSecrets,
  fetchEnvSecrets,
  fetchDeployKeys,
  logScannerError,
} from './github-fetch'
import { buildLocationConfigUrl } from './location-config-url'
import type { ScanLogCollector } from './scan-log-collector'

const ThrottledOctokit = Octokit.plugin(throttling)

type DiscoveryResult = {
  secrets: DiscoveredSecret[]
  deployKeys: DiscoveredDeployKey[]
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  deployKeysCreated: number
  /** リソース種別ごとの内訳（scan_logs.summary に記録される） */
  summary?: ScanSummaryItem[]
}

export function createOctokit(config: { appId: string; privateKey: string }) {
  // 保存済みの秘密鍵が壊れた PEM（改行の欠落・スペース化等）でも、ここで修復してから使う。
  // 修復できない場合は octokit 内部の `DECODER routines::unsupported` ではなく
  // 原因の分かるメッセージで落とす。
  const privateKey = normalizeGitHubAppPrivateKey(config.privateKey)
  if (!privateKey) {
    throw new Error(
      'GitHub App の秘密鍵をパースできませんでした。インテグレーションの認証情報を設定し直してください。',
    )
  }

  return new App({
    appId: config.appId,
    privateKey,
    Octokit: ThrottledOctokit.defaults({
      throttle: {
        onRateLimit: (retryAfter, options, _octokit, retryCount) => {
          console.warn(
            `[scanner] Rate limit hit for ${options.method} ${options.url}, retrying after ${retryAfter}s (attempt ${retryCount + 1})`,
          )
          return retryCount < 2
        },
        onSecondaryRateLimit: (retryAfter, options, _octokit, retryCount) => {
          console.warn(
            `[scanner] Secondary rate limit hit for ${options.method} ${options.url}, retrying after ${retryAfter}s`,
          )
          return retryCount < 1
        },
      },
    }),
  })
}

export async function fetchOrgName(app: App, installationId: number): Promise<string> {
  const octokit = await app.getInstallationOctokit(installationId)
  const { data } = await octokit.request('GET /app/installations/{installation_id}', {
    installation_id: installationId,
  })
  const account = data.account as { login?: string } | null
  return account?.login ?? `installation-${installationId}`
}

export async function discoverSecrets(
  app: App,
  installationId: number,
  orgName: string,
  collector?: ScanLogCollector,
): Promise<DiscoveryResult> {
  const octokit = await app.getInstallationOctokit(installationId)

  const orgSecrets = await fetchOrgSecrets(octokit, orgName, collector)

  const repos: RepoInfo[] = []
  try {
    let page = 1

    while (true) {
      const { data } = await octokit.request(
        'GET /installation/repositories',
        { per_page: 100, page },
      )

      for (const repo of data.repositories) {
        repos.push(repo)
      }

      if (data.repositories.length < 100) break
      page++
    }
  } catch (err) {
    // リポジトリ一覧が取れないと repo 配下の Location が「消えた」ように見えてしまうため、
    // 必ず warn として scan_log_entries に残す（status は partial になる）
    logScannerError('fetching installation repositories', err, collector)
  }

  const perRepoResults = await Promise.all(
    repos.flatMap((repo) => [
      fetchRepoSecrets(octokit, orgName, repo, collector),
      fetchEnvSecrets(octokit, orgName, repo, collector),
      fetchDeployKeys(octokit, orgName, repo, collector),
    ]),
  )

  const secrets: DiscoveredSecret[] = [...orgSecrets]
  const deployKeys: DiscoveredDeployKey[] = []

  for (const result of perRepoResults) {
    if (Array.isArray(result)) {
      for (const item of result) {
        if ('keyTitle' in item) {
          deployKeys.push(item as DiscoveredDeployKey)
        } else {
          secrets.push(item as DiscoveredSecret)
        }
      }
    }
  }

  return { secrets, deployKeys }
}

export async function scanGitHubIntegration(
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

  if (integration.type !== 'github') {
    throw new Error(`Integration ${integrationId} is not a GitHub integration`)
  }

  const dbCred = await readGitHubCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('GitHub integration credential is not configured')
  }
  const config = { appId: dbCred.appId, privateKey: dbCred.privateKey, installationId: dbCred.installationId, method: dbCred.method }

  const app = createOctokit({ appId: config.appId, privateKey: config.privateKey })
  const orgName = await fetchOrgName(app, config.installationId)

  // GitHub プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'github', {
    actorType: 'system',
    actorId: null,
  })

  collector.info(`GitHub インテグレーション「${integration.displayName}」をスキャンします（org: ${orgName}）`)
  const { secrets: discovered, deployKeys } = await discoverSecrets(app, config.installationId, orgName, collector)
  collector.info(`Secret ${discovered.length} 件・Deploy Key ${deployKeys.length} 件を検出しました`)

  // 検出された locationType（プリセットの key）を組織の serviceId / typeId に解決する
  const resolvedTypes = new Map<string, { serviceId: string; typeId: string } | null>()
  for (const key of new Set(discovered.map((s) => s.locationType))) {
    const resolved = await resolveLocationType(organizationId, key)
    if (!resolved) {
      collector.warn(`Location タイプ「${key}」を解決できないため、該当する Location をスキップします`, { locationType: key })
    }
    resolvedTypes.set(key, resolved)
  }

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0 }
    const seenIdentifiers: string[] = []

    for (const secret of discovered) {
      const identifier = `${secret.locationType}:${secret.path}:${secret.name}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      const resolvedType = resolvedTypes.get(secret.locationType)
      if (!resolvedType) continue

      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(secret.locationType, secret.path)

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.typeId, resolvedType.typeId),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          serviceId: resolvedType.serviceId,
          typeId: resolvedType.typeId,
          identifier,
          path: secret.path,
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
            deletedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(identityLocations.id, existing.id))
        result.updated++
      }
    }

    // Deploy key 処理: Credential を生成
    const ghDeployKeyResolved = await resolveServiceKeyType(organizationId, 'GitHub', 'Deploy Key')

    if (!ghDeployKeyResolved) {
      collector.warn('GitHub サービスが有効化されていないため、Deploy Key の Credential 作成をスキップします')
    }

    for (const dk of deployKeys) {
      if (!ghDeployKeyResolved) continue

      const deployKeyId = String(dk.rawMetadata['id'])
      const existingCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyTypeId, ghDeployKeyResolved.keyTypeId),
          eq(identityCredentials.identifierHint, deployKeyId),
        ),
      })

      if (!existingCredential) {
        const readOnly = dk.rawMetadata['read_only'] === true
        const configUrl = `https://github.com/${dk.repoPath.split('/').map(encodeURIComponent).join('/')}/settings/keys/${encodeURIComponent(deployKeyId)}`
        await tx.insert(identityCredentials).values({
          id: createId(),
          organizationId,
          serviceId: ghDeployKeyResolved.serviceId,
          keyTypeId: ghDeployKeyResolved.keyTypeId,
          purpose: `GitHub Deploy Key for ${dk.repoPath}`,
          permissions: { source: 'scanner', summary: readOnly ? 'read-only' : 'read-write' },
          sensitivityLevel: 'medium',
          identifierHint: deployKeyId,
          configUrl,
          enrichmentSource: 'scanner',
          enrichedBy: null,
        })
        result.deployKeysCreated++
      }
    }

    if (seenIdentifiers.length > 0) {
      const deleted = await tx
        .update(identityLocations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(identityLocations.integrationId, integrationId),
            isNull(identityLocations.deletedAt),
            notInArray(identityLocations.identifier, seenIdentifiers),
          ),
        )
        .returning()
      result.deleted = deleted.length
    } else {
      const deleted = await tx
        .update(identityLocations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(identityLocations.integrationId, integrationId),
            isNull(identityLocations.deletedAt),
          ),
        )
        .returning()
      result.deleted = deleted.length
    }

    result.summary = [
      {
        resource: 'github_secrets',
        found: discovered.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
      {
        resource: 'github_deploy_keys',
        found: deployKeys.length,
        credentialsCreated: result.deployKeysCreated,
      },
    ]

    return result
  })
}
