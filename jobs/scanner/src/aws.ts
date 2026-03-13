import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, nhiLinks, integrations } from '@seiton/db'
import {
  createAwsClients,
  fetchIamAccessKeys,
  fetchSecretsManagerSecrets,
} from './aws-fetch'

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  credentialsCreated: number
}

export function parseAwsConfig(config: unknown): { roleArn: string; region: string } {
  if (typeof config !== 'object' || config === null) {
    throw new Error('AWS integration config is missing or invalid')
  }
  const c = config as Record<string, unknown>
  if (typeof c['roleArn'] !== 'string' || !c['roleArn']) {
    throw new Error('AWS integration config is missing roleArn')
  }
  if (typeof c['region'] !== 'string' || !c['region']) {
    throw new Error('AWS integration config is missing region')
  }
  return { roleArn: c['roleArn'], region: c['region'] }
}

export function extractAccountId(roleArn: string): string {
  // arn:aws:iam::123456789012:role/RoleName
  // arn:aws-cn:iam::123456789012:role/RoleName
  // arn:aws-us-gov:iam::123456789012:role/RoleName
  const match = roleArn.match(/^arn:aws[^:]*:iam::(\d{12}):/)
  if (!match?.[1]) {
    throw new Error(`Cannot extract account ID from role ARN: ${roleArn}`)
  }
  return match[1]
}

export async function scanAwsIntegration(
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

  if (integration.type !== 'aws') {
    throw new Error(`Integration ${integrationId} is not an AWS integration`)
  }

  const { roleArn, region } = parseAwsConfig(integration.config)
  const accountId = extractAccountId(roleArn)

  console.log(`[scanner] Scanning AWS integration: ${integration.displayName} (account: ${accountId}, region: ${region})`)

  const clients = await createAwsClients(roleArn, region)

  const [iamKeys, smSecrets] = await Promise.all([
    fetchIamAccessKeys(clients.iam),
    fetchSecretsManagerSecrets(clients.secretsManager),
  ])

  console.log(`[scanner] Discovered ${iamKeys.length} IAM access keys, ${smSecrets.length} Secrets Manager secrets`)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return db.transaction(async (tx: any) => {
    const result: ScanResult = { found: 0, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    const seenIdentifiers: string[] = []

    // Secrets Manager シークレットの処理（Location のみ、Credential は作らない）
    for (const secret of smSecrets) {
      result.found++
      const identifier = `aws_secrets_manager:${secret.arn}`
      seenIdentifiers.push(identifier)

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.locationType, 'aws_secrets_manager'),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          integrationType: 'aws',
          locationType: 'aws_secrets_manager',
          identifier,
          path: secret.name,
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

    // IAM Access Keys の処理: Location (IAM ユーザー単位) + Credential (キー単位) + Link
    const userLocationCache = new Map<string, string>() // userName -> locationId

    for (const key of iamKeys) {
      result.found++

      // 1. aws_iam_key Location を find or create（ユーザー単位）
      let locationId: string
      const cachedLocationId = userLocationCache.get(key.userName)
      if (cachedLocationId) {
        locationId = cachedLocationId
      } else {
        const userIdentifier = `aws_iam_key:${accountId}:${key.userName}`
        seenIdentifiers.push(userIdentifier)

        const existingLocation = await tx.query.identityLocations.findFirst({
          where: and(
            eq(identityLocations.integrationId, integrationId),
            eq(identityLocations.locationType, 'aws_iam_key'),
            eq(identityLocations.identifier, userIdentifier),
          ),
        })

        if (existingLocation) {
          await tx
            .update(identityLocations)
            .set({
              lastSeenAt: new Date(),
              rawMetadata: { accountId, userName: key.userName },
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
            integrationType: 'aws',
            locationType: 'aws_iam_key',
            identifier: userIdentifier,
            path: `${accountId}/${key.userName}`,
            rawMetadata: { accountId, userName: key.userName },
            firstDetectedAt: new Date(),
            lastSeenAt: new Date(),
          })
        }
        userLocationCache.set(key.userName, locationId)
      }

      // 2. Credential を find or create（アクセスキー単位）
      const identifierHint = key.accessKeyId.slice(-4)
      const existingCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyType, 'iam_access_key'),
          eq(identityCredentials.identifierHint, identifierHint),
          eq(identityCredentials.serviceName, `AWS IAM (${key.userName})`),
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
          serviceName: `AWS IAM (${key.userName})`,
          keyType: 'iam_access_key',
          purpose: `IAM Access Key for ${key.userName} (${key.status})`,
          sensitivityLevel: 'high',
          identifierHint,
          enrichmentSource: 'scanner',
          enrichedBy: null,
        })
        result.credentialsCreated++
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

    // Soft-delete: スキャンで検出されなかった既存 Location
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
