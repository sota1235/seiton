import {
  paginateListAccessKeys,
  paginateListUsers,
  type IAMClient,
} from '@aws-sdk/client-iam'
import { paginateListSecrets, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { logScannerError } from './github-fetch'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'

export type DiscoveredAWSSecret = {
  name: string
  arn: string | null
  region: string
  locationType: typeof LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER
  tags: Record<string, string>
  rawMetadata: Record<string, unknown>
}

export type DiscoveredIAMUser = {
  userName: string
  userId: string | null
  arn: string | null
}

export type DiscoveredIAMAccessKey = {
  accessKeyId: string
  userName: string
  rawMetadata: Record<string, unknown>
}

export async function fetchSecretsManagerSecrets(
  client: SecretsManagerClient,
  region: string,
): Promise<DiscoveredAWSSecret[]> {
  try {
    const results: DiscoveredAWSSecret[] = []

    for await (const page of paginateListSecrets({ client }, { MaxResults: 100 })) {
      for (const secret of page.SecretList ?? []) {
        if (!secret.Name) continue

        const tags: Record<string, string> = {}
        for (const tag of secret.Tags ?? []) {
          if (tag.Key) tags[tag.Key] = tag.Value ?? ''
        }

        results.push({
          name: secret.Name,
          arn: secret.ARN ?? null,
          region,
          locationType: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER,
          tags,
          rawMetadata: {
            arn: secret.ARN ?? null,
            description: secret.Description ?? null,
            createdDate: secret.CreatedDate ? secret.CreatedDate.toISOString() : null,
            lastChangedDate: secret.LastChangedDate ? secret.LastChangedDate.toISOString() : null,
            lastAccessedDate: secret.LastAccessedDate ? secret.LastAccessedDate.toISOString() : null,
            rotationEnabled: secret.RotationEnabled ?? false,
            tags,
          },
        })
      }
    }

    return results
  } catch (err) {
    logScannerError(`fetching Secrets Manager secrets in region ${region}`, err)
    return []
  }
}

export async function fetchIAMUsers(client: IAMClient): Promise<DiscoveredIAMUser[]> {
  try {
    const results: DiscoveredIAMUser[] = []

    for await (const page of paginateListUsers({ client }, { MaxItems: 100 })) {
      for (const user of page.Users ?? []) {
        if (!user.UserName) continue
        results.push({
          userName: user.UserName,
          userId: user.UserId ?? null,
          arn: user.Arn ?? null,
        })
      }
    }

    return results
  } catch (err) {
    logScannerError('fetching IAM users', err)
    return []
  }
}

export async function fetchIAMAccessKeys(
  client: IAMClient,
  userName: string,
): Promise<DiscoveredIAMAccessKey[]> {
  try {
    const results: DiscoveredIAMAccessKey[] = []

    for await (const page of paginateListAccessKeys({ client }, { UserName: userName, MaxItems: 100 })) {
      for (const key of page.AccessKeyMetadata ?? []) {
        if (!key.AccessKeyId) continue
        results.push({
          accessKeyId: key.AccessKeyId,
          userName,
          rawMetadata: {
            accessKeyId: key.AccessKeyId,
            userName,
            status: key.Status ?? null,
            createDate: key.CreateDate ? key.CreateDate.toISOString() : null,
          },
        })
      }
    }

    return results
  } catch (err) {
    logScannerError(`fetching IAM access keys for user ${userName}`, err)
    return []
  }
}
