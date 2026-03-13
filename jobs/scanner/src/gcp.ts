import { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import { ProjectsClient } from '@google-cloud/resource-manager'
import { google, type iam_v1 } from 'googleapis'
import { GoogleAuth } from 'google-auth-library'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, nhiLinks, integrations } from '@seiton/db'
import { getGCPConfig } from '@seiton/shared'
import {
  type DiscoveredGCPSecret,
  type DiscoveredServiceAccountKey,
  fetchSecretManagerSecrets,
  fetchServiceAccounts,
  fetchServiceAccountKeys,
  fetchOrganizationProjects,
} from './gcp-fetch'

type GCPClients = {
  secretManager: SecretManagerServiceClient
  iam: iam_v1.Iam
  resourceManager: ProjectsClient
}

type DiscoveryResult = {
  secrets: DiscoveredGCPSecret[]
  serviceAccountKeys: DiscoveredServiceAccountKey[]
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  serviceAccountKeysCreated: number
}

export function createGCPClients(serviceAccountKeyJson: string): GCPClients {
  const credentials = JSON.parse(serviceAccountKeyJson)

  const secretManager = new SecretManagerServiceClient({ credentials })

  const auth = new GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  })
  const iam = google.iam({ version: 'v1', auth })

  const resourceManager = new ProjectsClient({ credentials })

  return { secretManager, iam, resourceManager }
}

export async function discoverGCPResources(
  secretManager: SecretManagerServiceClient,
  iam: iam_v1.Iam,
  projectIds: string[],
): Promise<DiscoveryResult> {
  const projectResults = await Promise.all(
    projectIds.map(async (projectId) => {
      const [secrets, serviceAccountList] = await Promise.all([
        fetchSecretManagerSecrets(secretManager, projectId),
        fetchServiceAccounts(iam, projectId),
      ])

      const keyResults = await Promise.all(
        serviceAccountList.map((sa) => fetchServiceAccountKeys(iam, projectId, sa.email)),
      )

      return { secrets, serviceAccountKeys: keyResults.flat() }
    }),
  )

  return {
    secrets: projectResults.flatMap((r) => r.secrets),
    serviceAccountKeys: projectResults.flatMap((r) => r.serviceAccountKeys),
  }
}

function extractSetterEmail(labels: Record<string, string> | null | undefined): string | null {
  if (!labels) return null
  return labels['created_by'] ?? labels['owner'] ?? labels['creator'] ?? null
}

export async function scanGCPIntegration(
  integrationId: string,
  organizationId: string,
): Promise<ScanResult> {
  const config = getGCPConfig()
  if (!config) {
    throw new Error('GCP integration is not configured')
  }

  const integration = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, integrationId),
      eq(integrations.organizationId, organizationId),
    ),
  })

  if (!integration) {
    throw new Error(`Integration ${integrationId} not found`)
  }

  if (integration.type !== 'gcp') {
    throw new Error(`Integration ${integrationId} is not a GCP integration`)
  }

  const { secretManager, iam, resourceManager } = createGCPClients(config.serviceAccountKeyJson)

  let projectIds: string[]
  if (config.organizationId) {
    console.log(`[scanner] Scanning GCP organization: ${config.organizationId}`)
    const projects = await fetchOrganizationProjects(resourceManager, config.organizationId)
    projectIds = projects.map((p) => p.projectId)
    console.log(`[scanner] Found ${projectIds.length} active projects in organization`)
    if (projectIds.length === 0) {
      console.log('[scanner] No active projects found in organization, skipping scan')
    }
  } else if (config.projectId) {
    projectIds = [config.projectId]
  } else {
    throw new Error('Either GCP_ORGANIZATION_ID or GCP_PROJECT_ID must be configured')
  }

  console.log(`[scanner] Scanning GCP integration: ${integration.displayName} (projects: ${projectIds.join(', ')})`)
  const { secrets: discovered, serviceAccountKeys } = await discoverGCPResources(secretManager, iam, projectIds)
  console.log(`[scanner] Discovered ${discovered.length} secrets, ${serviceAccountKeys.length} SA keys`)

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length, created: 0, updated: 0, deleted: 0, serviceAccountKeysCreated: 0 }
    const seenIdentifiers: string[] = []

    // Secret Manager シークレット処理
    for (const secret of discovered) {
      const identifier = `gcp_secret_manager:${secret.projectId}:${secret.name}`
      seenIdentifiers.push(identifier)

      const setterEmail = extractSetterEmail(
        secret.rawMetadata['labels'] as Record<string, string> | null,
      )

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.locationType, 'gcp_secret_manager'),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          integrationType: 'gcp',
          locationType: 'gcp_secret_manager',
          identifier,
          path: `${secret.projectId}/${secret.name}`,
          rawMetadata: secret.rawMetadata,
          setterEmail,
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
            setterEmail,
            deletedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(identityLocations.id, existing.id))
        result.updated++
      }
    }

    // SA キー処理: Location (gcp_sa_key) + Credential + Link を生成
    const saLocationCache = new Map<string, string>() // saEmail -> locationId

    for (const saKey of serviceAccountKeys) {
      // 1. gcp_sa_key Location を find or create（SA 単位）
      let locationId = saLocationCache.get(saKey.serviceAccountEmail)
      if (!locationId) {
        const saIdentifier = `gcp_sa_key:${saKey.projectId}:${saKey.serviceAccountEmail}`
        seenIdentifiers.push(saIdentifier)

        const existingLocation = await tx.query.identityLocations.findFirst({
          where: and(
            eq(identityLocations.integrationId, integrationId),
            eq(identityLocations.locationType, 'gcp_sa_key'),
            eq(identityLocations.identifier, saIdentifier),
          ),
        })

        if (existingLocation) {
          await tx
            .update(identityLocations)
            .set({
              lastSeenAt: new Date(),
              rawMetadata: { serviceAccountEmail: saKey.serviceAccountEmail, projectId: saKey.projectId },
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
            integrationType: 'gcp',
            locationType: 'gcp_sa_key',
            identifier: saIdentifier,
            path: `${saKey.projectId}/${saKey.serviceAccountEmail}`,
            rawMetadata: { serviceAccountEmail: saKey.serviceAccountEmail, projectId: saKey.projectId },
            firstDetectedAt: new Date(),
            lastSeenAt: new Date(),
          })
        }
        saLocationCache.set(saKey.serviceAccountEmail, locationId)
      }

      // 2. Credential を find or create
      const identifierHint = saKey.keyId.slice(-12)
      const existingCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyType, 'sa_key'),
          eq(identityCredentials.identifierHint, identifierHint),
        ),
      })

      let credentialId: string
      if (existingCredential) {
        credentialId = existingCredential.id
      } else {
        credentialId = createId()
        await tx.insert(identityCredentials).values({
          id: credentialId,
          organizationId,
          serviceName: saKey.serviceAccountEmail,
          keyType: 'sa_key',
          purpose: `GCP Service Account Key for ${saKey.serviceAccountEmail}`,
          permissions: 'service-account',
          sensitivityLevel: 'high',
          identifierHint,
          enrichmentSource: 'scanner',
          enrichedBy: null,
        })
        result.serviceAccountKeysCreated++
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

    // soft-delete: 今回検出されなかった location を削除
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
