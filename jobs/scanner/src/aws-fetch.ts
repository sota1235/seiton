import {
  GetAccessKeyLastUsedCommand,
  paginateListAccessKeys,
  paginateListUsers,
  type IAMClient,
} from '@aws-sdk/client-iam'
import { paginateListRegions, type AccountClient } from '@aws-sdk/client-account'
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
  /**
   * 最終使用日時。取得できなかった場合と、一度も使われていない場合はいずれも null。
   * AWS は 2015-04-22 より前の利用を記録していないため、それ以前の利用も null になる
   */
  lastUsedAt: Date | null
  /**
   * GetAccessKeyLastUsed の呼び出し自体に失敗した。
   * null の lastUsedAt が「未使用」ではなく「不明」であることを呼び出し元へ伝え、
   * スキャンログの警告（= partial 判定）につなげる
   */
  lastUsedLookupFailed: boolean
  /** キーの状態（active / inactive / expired）。AWS が返さなかった場合は null */
  status: string | null
  rawMetadata: Record<string, unknown>
}

export type RegionsFetchResult = AWSFetchResult<string> & {
  /** account:ListRegions の権限がない（ロールの引き受けの失敗とは区別する） */
  permissionDenied: boolean
}

/** アカウントで有効なリージョンを取得する。無効にしているリージョンは含めない */
export async function fetchEnabledRegions(client: AccountClient): Promise<RegionsFetchResult> {
  try {
    const results: string[] = []
    for await (const page of paginateListRegions(
      { client },
      { MaxResults: 50, RegionOptStatusContains: ['ENABLED', 'ENABLED_BY_DEFAULT'] },
    )) {
      for (const region of page.Regions ?? []) {
        if (region.RegionName) results.push(region.RegionName)
      }
    }
    return { items: results.sort(), failed: false, errorMessage: null, permissionDenied: false }
  } catch (err) {
    logScannerError('fetching enabled regions', err)
    const permissionDenied =
      err instanceof Error && err.name.startsWith('AccessDenied') && err.message.includes('account:ListRegions')
    return { items: [], failed: true, errorMessage: toFetchErrorMessage(err), permissionDenied }
  }
}

/**
 * AWS Organizations の SCP（サービスコントロールポリシー）による拒否か。
 * エラーコードはほかの権限不足と同じ AccessDeniedException なので、メッセージで見分ける
 */
function isDeniedByServiceControlPolicy(err: unknown): boolean {
  return err instanceof Error && err.name.startsWith('AccessDenied') && /service control policy/i.test(err.message)
}

export type SecretsFetchResult = AWSFetchResult<DiscoveredAWSSecret> & {
  /** 組織の SCP で、このリージョンの利用が禁止されている */
  deniedByScp: boolean
}

export async function fetchSecretsManagerSecrets(
  client: SecretsManagerClient,
  region: string,
): Promise<SecretsFetchResult> {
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

    return { items: results, failed: false, errorMessage: null, deniedByScp: false }
  } catch (err) {
    logScannerError(`fetching Secrets Manager secrets in region ${region}`, err)
    return { items: [], failed: true, errorMessage: toFetchErrorMessage(err), deniedByScp: isDeniedByServiceControlPolicy(err) }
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

/**
 * アクセスキーの最終使用日時を取得する。
 *
 * Credential Report（GenerateCredentialReport / GetCredentialReport）なら 1 回の取得で
 * 全ユーザー分が得られるが、レポートにはアクセスキー ID が含まれず、作成日時での
 * 突き合わせが必要になる。棚卸しで失効判断に使う値を別の鍵へ誤って紐付ける危険が
 * あるため、鍵ごとに明示的に問い合わせる方式を採る。
 *
 * 失敗しても鍵自体の情報は有効なので、失敗フラグ付きの null を返して呼び出し元の
 * 処理を続行させる（欠落は aws.ts がスキャンログの警告として記録する）。
 */
async function fetchAccessKeyLastUsed(
  client: IAMClient,
  accessKeyId: string,
): Promise<{ lastUsedAt: Date | null; failed: boolean }> {
  try {
    const response = await client.send(new GetAccessKeyLastUsedCommand({ AccessKeyId: accessKeyId }))
    // 一度も使われていない場合 LastUsedDate は返らない
    return { lastUsedAt: response.AccessKeyLastUsed?.LastUsedDate ?? null, failed: false }
  } catch (err) {
    logScannerError(`fetching last used date for access key ${accessKeyId}`, err)
    return { lastUsedAt: null, failed: true }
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
        // IAM ユーザーあたり最大 2 件のため、ここは並列化せず素直に順次取得する
        const lastUsed = await fetchAccessKeyLastUsed(client, key.AccessKeyId)
        results.push({
          accessKeyId: key.AccessKeyId,
          userName,
          lastUsedAt: lastUsed.lastUsedAt,
          lastUsedLookupFailed: lastUsed.failed,
          // 他の連携の issuer_status と表記をそろえるため小文字にする
          status: key.Status?.toLowerCase() ?? null,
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
