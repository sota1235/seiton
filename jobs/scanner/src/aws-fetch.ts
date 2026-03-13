import {
  IAMClient,
  ListUsersCommand,
  ListAccessKeysCommand,
  GetAccessKeyLastUsedCommand,
} from '@aws-sdk/client-iam'
import {
  SecretsManagerClient,
  ListSecretsCommand,
} from '@aws-sdk/client-secrets-manager'
import {
  STSClient,
  AssumeRoleCommand,
} from '@aws-sdk/client-sts'

export type DiscoveredIamAccessKey = {
  userName: string
  accessKeyId: string
  status: string
  createDate: Date | undefined
  lastUsedDate: Date | undefined
  lastUsedService: string | undefined
  lastUsedRegion: string | undefined
  rawMetadata: Record<string, unknown>
}

export type DiscoveredSmSecret = {
  name: string
  arn: string
  createdDate: Date | undefined
  lastChangedDate: Date | undefined
  lastAccessedDate: Date | undefined
  tags: Record<string, string>
  rawMetadata: Record<string, unknown>
}

export type AwsClients = {
  iam: IAMClient
  secretsManager: SecretsManagerClient
}

export async function createAwsClients(roleArn: string, region: string): Promise<AwsClients> {
  const sts = new STSClient({ region })
  const response = await sts.send(
    new AssumeRoleCommand({
      RoleArn: roleArn,
      RoleSessionName: 'seiton-scanner',
      DurationSeconds: 3600,
    }),
  )

  const credentials = response.Credentials
  if (!credentials?.AccessKeyId || !credentials.SecretAccessKey || !credentials.SessionToken) {
    throw new Error('AssumeRole succeeded but credentials are missing')
  }

  const assumedCredentials = {
    accessKeyId: credentials.AccessKeyId,
    secretAccessKey: credentials.SecretAccessKey,
    sessionToken: credentials.SessionToken,
  }

  const iam = new IAMClient({ region, credentials: assumedCredentials })
  const secretsManager = new SecretsManagerClient({ region, credentials: assumedCredentials })

  return { iam, secretsManager }
}

export async function fetchIamAccessKeys(iam: IAMClient): Promise<DiscoveredIamAccessKey[]> {
  const results: DiscoveredIamAccessKey[] = []

  let users: Array<{ UserName: string | undefined }>
  try {
    users = []
    let marker: string | undefined

    while (true) {
      const response = await iam.send(new ListUsersCommand({ Marker: marker, MaxItems: 100 }))
      for (const user of response.Users ?? []) {
        users.push(user)
      }

      if (!response.IsTruncated) break
      marker = response.Marker
    }
  } catch (err) {
    logAwsScannerError('listing IAM users', err)
    return []
  }

  for (const user of users) {
    const userName = user.UserName
    if (!userName) continue

    try {
      let keyMarker: string | undefined

      while (true) {
        const keysResponse = await iam.send(
          new ListAccessKeysCommand({ UserName: userName, Marker: keyMarker, MaxItems: 100 }),
        )

        for (const key of keysResponse.AccessKeyMetadata ?? []) {
          const accessKeyId = key.AccessKeyId
          if (!accessKeyId) continue

          let lastUsedDate: Date | undefined
          let lastUsedService: string | undefined
          let lastUsedRegion: string | undefined

          try {
            const lastUsedResponse = await iam.send(
              new GetAccessKeyLastUsedCommand({ AccessKeyId: accessKeyId }),
            )
            const lastUsed = lastUsedResponse.AccessKeyLastUsed
            lastUsedDate = lastUsed?.LastUsedDate
            lastUsedService = lastUsed?.ServiceName
            lastUsedRegion = lastUsed?.Region
          } catch (lastUsedErr) {
            logAwsScannerError(`GetAccessKeyLastUsed for ${userName}/${accessKeyId}`, lastUsedErr)
          }

          results.push({
            userName,
            accessKeyId,
            status: key.Status ?? 'Unknown',
            createDate: key.CreateDate,
            lastUsedDate,
            lastUsedService,
            lastUsedRegion,
            rawMetadata: {
              userName,
              accessKeyId,
              status: key.Status,
              createDate: key.CreateDate?.toISOString(),
              lastUsedDate: lastUsedDate?.toISOString(),
              lastUsedService,
              lastUsedRegion,
            },
          })
        }

        if (!keysResponse.IsTruncated) break
        keyMarker = keysResponse.Marker
      }
    } catch (err) {
      logAwsScannerError(`fetching access keys for user ${userName}`, err)
    }
  }

  return results
}

export async function fetchSecretsManagerSecrets(
  sm: SecretsManagerClient,
): Promise<DiscoveredSmSecret[]> {
  const results: DiscoveredSmSecret[] = []

  try {
    let nextToken: string | undefined

    while (true) {
      const response = await sm.send(new ListSecretsCommand({ NextToken: nextToken, MaxResults: 100 }))

      for (const secret of response.SecretList ?? []) {
        if (!secret.Name || !secret.ARN) continue

        const tags: Record<string, string> = {}
        for (const tag of secret.Tags ?? []) {
          if (tag.Key && tag.Value !== undefined) {
            tags[tag.Key] = tag.Value
          }
        }

        results.push({
          name: secret.Name,
          arn: secret.ARN,
          createdDate: secret.CreatedDate,
          lastChangedDate: secret.LastChangedDate,
          lastAccessedDate: secret.LastAccessedDate,
          tags,
          rawMetadata: {
            name: secret.Name,
            arn: secret.ARN,
            createdDate: secret.CreatedDate?.toISOString(),
            lastChangedDate: secret.LastChangedDate?.toISOString(),
            lastAccessedDate: secret.LastAccessedDate?.toISOString(),
            tags,
            description: secret.Description,
            kmsKeyId: secret.KmsKeyId,
            rotationEnabled: secret.RotationEnabled,
          },
        })
      }

      nextToken = response.NextToken
      if (!nextToken) break
    }
  } catch (err) {
    logAwsScannerError('listing Secrets Manager secrets', err)
    return []
  }

  return results
}

function classifyAwsError(err: unknown): { statusCode: number | null; errorName: string; message: string; isPermissionError: boolean } {
  const message = err instanceof Error ? err.message : String(err)
  const errorName = err instanceof Error ? err.name : 'UnknownError'

  if (typeof err === 'object' && err !== null && '$metadata' in err) {
    const metadata = (err as { $metadata: { httpStatusCode?: number } }).$metadata
    const statusCode = metadata.httpStatusCode ?? null
    const isPermissionError = errorName === 'AccessDeniedException' || statusCode === 403
    return { statusCode, errorName, message, isPermissionError }
  }

  return { statusCode: null, errorName, message, isPermissionError: errorName === 'AccessDeniedException' }
}

export function logAwsScannerError(context: string, err: unknown): void {
  const { statusCode, message, isPermissionError } = classifyAwsError(err)
  if (isPermissionError) {
    console.warn(`[scanner:aws] Permission error (HTTP ${statusCode ?? 'N/A'}) ${context}: ${message}`)
  } else if (statusCode !== null) {
    console.error(`[scanner:aws] HTTP ${statusCode} error ${context}: ${message}`)
  } else {
    console.error(`[scanner:aws] Unexpected error ${context}: ${message}`)
  }
}
