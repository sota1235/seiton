import { App } from '@octokit/app'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, integrations } from '@seiton/db'
import {
  type DiscoveredSecret,
  type RepoInfo,
  fetchOrgSecrets,
  fetchRepoSecrets,
  fetchEnvSecrets,
} from './github-fetch'

type GitHubIntegrationConfig = {
  installationId: number
  orgName: string
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
}

export function createOctokit() {
  const appId = process.env['GITHUB_APP_ID']
  const privateKey = process.env['GITHUB_APP_PRIVATE_KEY']

  if (!appId || !privateKey) {
    throw new Error('GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY must be set')
  }

  return new App({
    appId,
    privateKey: privateKey.replace(/\\n/g, '\n'),
  })
}

export async function discoverSecrets(
  app: App,
  installationId: number,
  orgName: string,
): Promise<DiscoveredSecret[]> {
  const octokit = await app.getInstallationOctokit(installationId)

  const orgSecrets = await fetchOrgSecrets(octokit, orgName)

  let repos: RepoInfo[] = []
  try {
    const { data } = await octokit.request(
      'GET /installation/repositories',
      { per_page: 100 },
    )
    repos = data.repositories
  } catch (err) {
    console.warn(`[scanner] Failed to fetch installation repositories:`, err)
  }

  const perRepoSecrets = await Promise.all(
    repos.flatMap((repo) => [
      fetchRepoSecrets(octokit, orgName, repo),
      fetchEnvSecrets(octokit, orgName, repo),
    ]),
  )

  return [...orgSecrets, ...perRepoSecrets.flat()]
}

export async function scanGitHubIntegration(
  integrationId: string,
  organizationId: string,
): Promise<ScanResult> {
  // Load integration config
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

  const config = integration.config as GitHubIntegrationConfig
  const app = createOctokit()

  console.log(`[scanner] Scanning GitHub integration: ${integration.displayName}`)
  // GitHub API 呼び出しはトランザクション外で実行（外部 I/O をトランザクション内に含めない）
  const discovered = await discoverSecrets(app, config.installationId, config.orgName)
  console.log(`[scanner] Discovered ${discovered.length} secrets`)

  // DB 書き込みをトランザクションで一括コミット（途中失敗で中途半端な状態を残さない）
  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length, created: 0, updated: 0, deleted: 0 }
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
        // Restore soft-deleted entries and update lastSeenAt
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

    // Soft-delete locations no longer present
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
      // No secrets found: soft-delete all existing non-deleted locations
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
