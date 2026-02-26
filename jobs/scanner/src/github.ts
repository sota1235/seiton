import { App } from '@octokit/app'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, integrations } from '@seiton/db'

type GitHubIntegrationConfig = {
  installationId: number
  orgName: string
}

type DiscoveredSecret = {
  name: string
  path: string
  locationType: 'github_org_secret' | 'github_repo_secret' | 'github_env_secret'
  rawMetadata: Record<string, unknown>
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
}

function createOctokit() {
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

async function discoverSecrets(
  app: App,
  installationId: number,
  orgName: string,
): Promise<DiscoveredSecret[]> {
  const octokit = await app.getInstallationOctokit(installationId)
  const discovered: DiscoveredSecret[] = []

  // Organization Secrets
  try {
    const { data: orgSecrets } = await octokit.request(
      'GET /orgs/{org}/actions/secrets',
      { org: orgName, per_page: 100 },
    )
    for (const secret of orgSecrets.secrets) {
      discovered.push({
        name: secret.name,
        path: `${orgName}`,
        locationType: 'github_org_secret',
        rawMetadata: {
          name: secret.name,
          visibility: secret.visibility,
          created_at: secret.created_at,
          updated_at: secret.updated_at,
          selected_repositories_url: secret.selected_repositories_url,
        },
      })
    }
  } catch (err) {
    console.warn(`[scanner] Failed to fetch org secrets for ${orgName}:`, err)
  }

  // Repository Secrets: list accessible repos for this installation
  try {
    const { data: reposData } = await octokit.request(
      'GET /installation/repositories',
      { per_page: 100 },
    )
    for (const repo of reposData.repositories) {
      try {
        const { data: repoSecrets } = await octokit.request(
          'GET /repos/{owner}/{repo}/actions/secrets',
          { owner: orgName, repo: repo.name, per_page: 100 },
        )
        for (const secret of repoSecrets.secrets) {
          discovered.push({
            name: secret.name,
            path: `${orgName}/${repo.name}`,
            locationType: 'github_repo_secret',
            rawMetadata: {
              name: secret.name,
              repo: repo.name,
              repo_full_name: repo.full_name,
              created_at: secret.created_at,
              updated_at: secret.updated_at,
            },
          })
        }
      } catch (err) {
        console.warn(`[scanner] Failed to fetch repo secrets for ${orgName}/${repo.name}:`, err)
      }

      // Environment Secrets
      try {
        const { data: envsData } = await octokit.request(
          'GET /repos/{owner}/{repo}/environments',
          { owner: orgName, repo: repo.name },
        )
        for (const env of envsData.environments ?? []) {
          try {
            const { data: envSecrets } = await octokit.request(
              'GET /repos/{owner}/{repo}/environments/{environment_name}/secrets',
              { owner: orgName, repo: repo.name, environment_name: env.name, per_page: 100 },
            )
            for (const secret of envSecrets.secrets) {
              discovered.push({
                name: secret.name,
                path: `${orgName}/${repo.name}/${env.name}`,
                locationType: 'github_env_secret',
                rawMetadata: {
                  name: secret.name,
                  repo: repo.name,
                  repo_full_name: repo.full_name,
                  environment: env.name,
                  created_at: secret.created_at,
                  updated_at: secret.updated_at,
                },
              })
            }
          } catch (err) {
            console.warn(`[scanner] Failed to fetch env secrets for ${orgName}/${repo.name}/${env.name}:`, err)
          }
        }
      } catch (err) {
        console.warn(`[scanner] Failed to fetch environments for ${orgName}/${repo.name}:`, err)
      }
    }
  } catch (err) {
    console.warn(`[scanner] Failed to fetch installation repositories:`, err)
  }

  return discovered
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
