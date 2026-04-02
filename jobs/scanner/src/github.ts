import { App } from '@octokit/app'
import { Octokit } from '@octokit/core'
import { throttling } from '@octokit/plugin-throttling'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, nhiLinks, integrations, resolveServiceKeyType, autoActivateForIntegration } from '@seiton/db'
import { getGitHubConfig } from '@seiton/shared'
import { readGitHubCredential } from '@seiton/credentials-db/reader'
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
}

export function createOctokit(config: { appId: string; privateKey: string }) {
  return new App({
    appId: config.appId,
    privateKey: config.privateKey.replace(/\\n/g, '\n'),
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
): Promise<DiscoveryResult> {
  const octokit = await app.getInstallationOctokit(installationId)

  const orgSecrets = await fetchOrgSecrets(octokit, orgName)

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
    logScannerError('fetching installation repositories', err)
  }

  const perRepoResults = await Promise.all(
    repos.flatMap((repo) => [
      fetchRepoSecrets(octokit, orgName, repo),
      fetchEnvSecrets(octokit, orgName, repo),
      fetchDeployKeys(octokit, orgName, repo),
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

  // DB 優先 → 環境変数フォールバックで credential を取得
  const dbCred = await readGitHubCredential(integrationId, organizationId)
  const config = dbCred
    ? { appId: dbCred.appId, privateKey: dbCred.privateKey, installationId: dbCred.installationId, method: dbCred.method }
    : getGitHubConfig()
  if (!config) {
    throw new Error('GitHub integration is not configured')
  }

  const app = createOctokit({ appId: config.appId, privateKey: config.privateKey })
  const orgName = await fetchOrgName(app, config.installationId)

  // GitHub プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'github', {
    actorType: 'system',
    actorId: null,
  })

  console.log(`[scanner] Scanning GitHub integration: ${integration.displayName} (org: ${orgName})`)
  const { secrets: discovered, deployKeys } = await discoverSecrets(app, config.installationId, orgName)
  console.log(`[scanner] Discovered ${discovered.length} secrets, ${deployKeys.length} deploy keys`)

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0 }
    const seenIdentifiers: string[] = []

    for (const secret of discovered) {
      const identifier = `${secret.locationType}:${secret.path}:${secret.name}`
      seenIdentifiers.push(identifier)

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.locationType, secret.locationType),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          integrationType: 'github',
          locationType: secret.locationType,
          identifier,
          path: secret.path,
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
            rawMetadata: secret.rawMetadata,
            deletedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(identityLocations.id, existing.id))
        result.updated++
      }
    }

    // Deploy key 処理: Location (github_repo) + Credential + Link を生成
    const repoLocationCache = new Map<string, string>() // repoPath -> locationId
    const ghDeployKeyResolved = await resolveServiceKeyType(organizationId, 'GitHub', 'Deploy Key')

    if (!ghDeployKeyResolved) {
      console.warn('[scanner] GitHub service not activated for this organization, skipping deploy key credential creation')
    }

    for (const dk of deployKeys) {
      // 1. github_repo Location を find or create
      let locationId = repoLocationCache.get(dk.repoPath)
      if (!locationId) {
        const repoIdentifier = `github_repo:${dk.repoPath}`
        seenIdentifiers.push(repoIdentifier)

        const existingLocation = await tx.query.identityLocations.findFirst({
          where: and(
            eq(identityLocations.integrationId, integrationId),
            eq(identityLocations.locationType, 'github_repo'),
            eq(identityLocations.identifier, repoIdentifier),
          ),
        })

        if (existingLocation) {
          await tx
            .update(identityLocations)
            .set({
              lastSeenAt: new Date(),
              rawMetadata: { repoName: dk.repoPath },
              deletedAt: null,
              updatedAt: new Date(),
            })
            .where(eq(identityLocations.id, existingLocation.id))
          locationId = existingLocation.id
        } else {
          locationId = createId()
          await tx.insert(identityLocations).values({
            id: locationId,
            organizationId,
            integrationId,
            integrationType: 'github',
            locationType: 'github_repo',
            identifier: repoIdentifier,
            path: dk.repoPath,
            rawMetadata: { repoName: dk.repoPath },
            firstDetectedAt: new Date(),
            lastSeenAt: new Date(),
          })
        }
        repoLocationCache.set(dk.repoPath, locationId)
      }

      // 2. Credential を find or create（サービスが有効化されている場合のみ）
      if (!ghDeployKeyResolved) continue

      const deployKeyId = String(dk.rawMetadata['id'])
      const existingCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyTypeId, ghDeployKeyResolved.keyTypeId),
          eq(identityCredentials.identifierHint, deployKeyId),
        ),
      })

      let credentialId: string
      if (existingCredential) {
        credentialId = existingCredential.id
      } else {
        credentialId = createId()
        const readOnly = dk.rawMetadata['read_only'] === true
        const configUrl = `https://github.com/${dk.repoPath.split('/').map(encodeURIComponent).join('/')}/settings/keys/${encodeURIComponent(deployKeyId)}`
        await tx.insert(identityCredentials).values({
          id: credentialId,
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

      // 3. nhi_links を find or create
      const existingLink = await tx.query.nhiLinks.findFirst({
        where: and(
          eq(nhiLinks.locationId, locationId),
          eq(nhiLinks.credentialId, credentialId),
        ),
      })

      if (!existingLink) {
        await tx.insert(nhiLinks).values({
          id: createId(),
          locationId,
          credentialId,
        })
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

    return result
  })
}
