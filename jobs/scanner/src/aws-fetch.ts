import {
  paginateListAccessKeys,
  paginateListUsers,
  type IAMClient,
} from '@aws-sdk/client-iam'
import { paginateListSecrets, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { logScannerError } from './scanner-error'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'

/**
 * 取得結果。
 *
 * `failed: true` は「0 件だった」ではなく「取得できなかった」ことを表す。
 * 両者を配列の長さだけで区別すると、API 失敗を「対象が消えた」と誤認して
 * 既存の Location を soft-delete してしまうため、明示的に分けている。
 */
export type AWSFetchResult<T> = {
  items: T[]
  failed: boolean
  /**
   * 取得に失敗した理由（成功時は null）。
   * スキャン失敗時のエラーへ含め、ログを見なくても画面で原因が分かるようにする
   */
  errorMessage: string | null
}

/** AWS SDK の例外に限らずメッセージを取り出す。長すぎる場合は切り詰める */
export function toFetchErrorMessage(err: unknown, maxLength = 200): string {
  const message = err instanceof Error ? err.message : String(err)
  const normalized = message.replace(/\s+/g, ' ').trim()
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}...` : normalized
}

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
): Promise<AWSFetchResult<DiscoveredAWSSecret>> {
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

    return { items: results, failed: false, errorMessage: null }
  } catch (err) {
    logScannerError(`fetching Secrets Manager secrets in region ${region}`, err)
    return { items: [], failed: true, errorMessage: toFetchErrorMessage(err) }
  }
}

export async function fetchIAMUsers(client: IAMClient): Promise<AWSFetchResult<DiscoveredIAMUser>> {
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

    return { items: results, failed: false, errorMessage: null }
  } catch (err) {
    logScannerError('fetching IAM users', err)
    return { items: [], failed: true, errorMessage: toFetchErrorMessage(err) }
  }
}

export async function fetchIAMAccessKeys(
  client: IAMClient,
  userName: string,
): Promise<AWSFetchResult<DiscoveredIAMAccessKey>> {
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

    return { items: results, failed: false, errorMessage: null }
  } catch (err) {
    logScannerError(`fetching IAM access keys for user ${userName}`, err)
    return { items: [], failed: true, errorMessage: toFetchErrorMessage(err) }
  }
}
