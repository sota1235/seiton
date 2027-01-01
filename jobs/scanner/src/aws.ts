import { AccountClient } from '@aws-sdk/client-account'
import { IAMClient } from '@aws-sdk/client-iam'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notLike } from 'drizzle-orm'
import {
  db,
  identityCredentials,
  identityLocations,
  resolveServiceKeyType,
  autoActivateForIntegration,
  resolveLocationType,
  LOCATION_TYPE_KEYS,
} from '@seiton/db'
import {
  type DiscoveredAWSSecret,
  type DiscoveredIAMAccessKey,
  fetchEnabledRegions,
  fetchSecretsManagerSecrets,
  fetchIAMUsers,
  fetchIAMAccessKeys,
} from './aws-fetch'
import {
  AWS_ALL_REGIONS,
  awsExternalIdForOrganization,
  awsRegionsFromConfig,
  ownerLabelKeysFromConfig,
  toCredentialName,
  type OwnerLabel,
  type AWSRegionSetting,
} from '@seiton/shared'
import { resolveAWSSourceCredentials } from './aws-credentials'
import { mapWithConcurrency } from './concurrency'
import {
  escapeLikePattern,
  shouldUpdateLastUsedAt,
  softDeleteMissingLocations,
  syncCredentialPresence,
  loadIntegrationOfType,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
  upsertScannedLocation,
  extractSetterEmail,
  toOwnerLabels,
} from './scan-helpers'
import { buildLocationConfigUrl } from './location-config-url'
import { buildLocationName } from './location-name'
import { applyOwnerLabels, loadOwnerDirectory } from './location-owners'
import type { ScanLogCollector } from './scan-log-collector'

/**
 * IAM の ListAccessKeys を同時に投げる上限。
 * IAM はレート制限が低く、ユーザー数だけ同時発行するとスロットリングで
 * アクセスキーが欠落するため、控えめな並列数に抑える
 */
const IAM_ACCESS_KEY_CONCURRENCY = 5

/** Secrets Manager の一覧を同時に取得するリージョン数の上限 */
const REGION_CONCURRENCY = 5

export type AWSIntegrationConfig = {
  roleArn: string
  /** Secrets Manager をスキャンするリージョン（1 つ以上）。'all' は、有効なリージョンをスキャンのたびに調べる */
  regions: AWSRegionSetting
  /**
   * AssumeRole・IAM・リージョン一覧の取得に使うリージョン。どれもリージョンで結果が変わらない。
   * regions から選ぶと、その 1 つが誤記や無効なリージョンだったときに全リージョンが失敗するため、
   * ロールのパーティションで必ず有効なリージョンを使う
   */
  primaryRegion: string
}

/** パーティション（ARN の 2 番目の要素）ごとの、最初から有効なリージョン */
const DEFAULT_REGION_BY_PARTITION: Record<string, string> = {
  aws: 'us-east-1',
  'aws-cn': 'cn-northwest-1',
  'aws-us-gov': 'us-gov-west-1',
}

type AWSClients = {
  iam: IAMClient
  secretsManagers: { region: string; client: SecretsManagerClient }[]
}

type DiscoveryResult = {
  secrets: DiscoveredAWSSecret[]
  accessKeys: DiscoveredIAMAccessKey[]
  /** シークレット一覧の取得自体に失敗したリージョン（0 件だったのとは区別する） */
  failedRegions: { region: string; reason: string; deniedByScp: boolean }[]
  /** IAM ユーザー一覧の取得に失敗した理由。成功時は null */
  usersFailureReason: string | null
  /** アクセスキー取得に失敗したユーザー数（一部だけ失敗した場合の欠落を検知する） */
  accessKeyFailures: number
}

type ScanResult = BaseScanResult & {
  credentialsCreated: number
  /** 最終使用日時を更新した Credential の件数 */
  credentialsUpdated: number
}

/**
 * integrations.config から AWS スキャンに必要な設定を取り出す。
 * AWS はキーを預からず、スキャナ実行環境の ambient credential から
 * AssumeRole する設計のため、config（非秘密）だけで完結する
 */
export function parseAWSIntegrationConfig(config: unknown): AWSIntegrationConfig {
  const record = (config ?? {}) as Record<string, unknown>
  const roleArn = typeof record['roleArn'] === 'string' ? record['roleArn'].trim() : ''
  const regions = awsRegionsFromConfig(record)

  if (!roleArn || regions.length === 0) {
    throw new Error('AWS integration config is missing roleArn or region')
  }

  // 表にないパーティションでは、指定されたリージョンを使うほかない
  const primaryRegion =
    DEFAULT_REGION_BY_PARTITION[roleArn.split(':')[1] ?? ''] ??
    (regions === AWS_ALL_REGIONS ? undefined : regions[0]) ??
    'us-east-1'

  return { roleArn, regions, primaryRegion }
}

/** 利用者のロールを、指定した ExternalId で引き受ける認証情報プロバイダを作る */
function assumeIntegrationRole(config: AWSIntegrationConfig, externalId: string) {
  // AssumeRole の「元」になる認証情報。undefined のときは AWS SDK の
  // デフォルト認証チェーン（環境変数 / ~/.aws / web identity / ECS / EC2）が使われる
  const sourceCredentials = resolveAWSSourceCredentials(config.primaryRegion)

  return fromTemporaryCredentials({
    params: {
      RoleArn: config.roleArn,
      RoleSessionName: 'seiton-scanner',
      ExternalId: externalId,
    },
    // exactOptionalPropertyTypes のため undefined を直接渡さず、ある場合だけ足す
    ...(sourceCredentials ? { masterCredentials: sourceCredentials } : {}),
    clientConfig: { region: config.primaryRegion },
  })
}

export type ExternalIdCheckResult =
  | { status: 'required' }
  | { status: 'not_required' }
  | { status: 'unknown'; reason: string }

/**
 * ロールの信頼ポリシーが ExternalId を条件にしているかを確かめる。
 *
 * 条件が無いロールは、どの ExternalId を渡しても引き受けられる。そこで毎回ランダムな値で
 * 引き受けを試し、拒否されれば条件があると判断する。ほかの条件で拒否されたものと
 * 混同しないよう、ExternalId 以外はスキャン本体と同じ内容で試す。
 * 値の形で通すかどうかを決める条件を「条件がある」と見誤らないよう、組織 ID と同じ作り方の値を使う。
 * 通信エラーなど、拒否以外の失敗では判断できないため unknown を返す。
 */
export async function checkExternalIdRequired(config: AWSIntegrationConfig): Promise<ExternalIdCheckResult> {
  try {
    await assumeIntegrationRole(config, awsExternalIdForOrganization(createId()))()
    return { status: 'not_required' }
  } catch (err) {
    if (err instanceof Error && err.name === 'AccessDenied') return { status: 'required' }
    return { status: 'unknown', reason: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * ロールの信頼ポリシーが ExternalId を条件にしていると確かめられなければ、スキャンを中止する。
 *
 * ロールの ARN は接続する人が入力する値で、その組織のロールだという裏付けは ExternalId の条件しかない。
 * 条件の無いロールは、ARN を知っていればほかの組織からも接続でき、シークレットの名前や IAM ユーザーが
 * その組織の台帳に入ってしまう。警告を出すだけでは防げないため、ロールを使う前に止める。
 * 確かめられなかった場合も、条件が無いロールを区別できないので同じ扱いにする
 * （docs/adr/033-require-aws-external-id.md）
 */
async function assertExternalIdRequired(config: AWSIntegrationConfig): Promise<void> {
  const check = await checkExternalIdRequired(config)
  if (check.status === 'required') return
  if (check.status === 'not_required') {
    throw new Error(
      'IAM ロールの信頼ポリシーに ExternalId の条件がないため、スキャンを中止しました。接続設定に表示されている ExternalId を条件に追加してください',
    )
  }
  throw new Error(
    `IAM ロールの信頼ポリシーに ExternalId の条件があるかを確認できなかったため、スキャンを中止しました: ${check.reason}`,
  )
}

type AWSCredentialsProvider = ReturnType<typeof assumeIntegrationRole>

/**
 * スキャンするリージョンを決める。一覧を取れないまま続けると、ほかのリージョンの Location を
 * 「消えた」と誤認してアーカイブするため、エラーにして中止する
 */
async function resolveScanRegions(config: AWSIntegrationConfig, credentials: AWSCredentialsProvider): Promise<string[]> {
  if (config.regions !== AWS_ALL_REGIONS) return config.regions

  const regions = await fetchEnabledRegions(new AccountClient({ region: config.primaryRegion, credentials }))
  if (regions.items.length === 0) {
    // ロールの引き受けに失敗したときもここに来る。その場合は IAM ポリシーを直しても解決しないため、案内を出さない
    const advice = regions.permissionDenied
      ? 'IAM ポリシーで account:ListRegions を許可するか、接続設定でリージョンを指定してください: '
      : ''
    throw new Error(
      `AWS のリージョンの一覧を取得できませんでした。${advice}${regions.errorMessage ?? '有効なリージョンがありません'}`,
    )
  }
  return regions.items
}

function createAWSClients(
  config: AWSIntegrationConfig,
  regions: string[],
  credentials: AWSCredentialsProvider,
): AWSClients {
  return {
    iam: new IAMClient({ region: config.primaryRegion, credentials }),
    secretsManagers: regions.map((region) => ({
      region,
      client: new SecretsManagerClient({ region, credentials }),
    })),
  }
}

export async function discoverAWSResources({ iam, secretsManagers }: AWSClients): Promise<DiscoveryResult> {
  const [secretResults, users] = await Promise.all([
    mapWithConcurrency(secretsManagers, REGION_CONCURRENCY, async ({ region, client }) => ({
      region,
      ...(await fetchSecretsManagerSecrets(client, region)),
    })),
    fetchIAMUsers(iam),
  ])

  const keyResults = await mapWithConcurrency(
    users.items,
    IAM_ACCESS_KEY_CONCURRENCY,
    (user) => fetchIAMAccessKeys(iam, user.userName),
  )

  return {
    secrets: secretResults.flatMap((r) => r.items),
    accessKeys: keyResults.flatMap((r) => r.items),
    failedRegions: secretResults
      .filter((r) => r.failed)
      .map(({ region, errorMessage, deniedByScp }) => ({
        region,
        reason: errorMessage ?? 'unknown error',
        deniedByScp,
      })),
    usersFailureReason: users.failed ? (users.errorMessage ?? 'unknown error') : null,
    accessKeyFailures: keyResults.filter((r) => r.failed).length,
  }
}


export async function scanAWSIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'aws', label: 'an AWS' })

  const config = parseAWSIntegrationConfig(integration.config)
  // リージョンの一覧もロールで取得するため、どの処理よりも先に確かめる
  await assertExternalIdRequired(config)
  const credentials = assumeIntegrationRole(config, awsExternalIdForOrganization(organizationId))

  // AWS プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'aws', SYSTEM_ACTOR)

  // Secrets Manager location のタイプを組織の serviceId / typeId に解決する
  const secretsManagerType = await resolveLocationType(organizationId, LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER)
  if (!secretsManagerType) {
    collector.warn('Location タイプ「aws_secrets_manager」を解決できないため、該当する Location をスキップします', { locationType: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER })
  }

  const regions = await resolveScanRegions(config, credentials)

  collector.info(`AWS インテグレーション「${integration.displayName}」をスキャンします（リージョン: ${regions.join(', ')}）`)

  const { secrets: discovered, accessKeys, failedRegions, usersFailureReason, accessKeyFailures } =
    await discoverAWSResources(createAWSClients(config, regions, credentials))

  // 一覧取得そのものが失敗した場合は「対象が 0 件」と区別できないため、DB を一切触らずに中止する。
  // そのまま続けると soft-delete が全 Location を削除済みにしたうえでスキャンが成功扱いになり、
  // 権限不足やトラストポリシーの不備がインベントリの消失として表面化してしまう
  const allRegionsFailed = failedRegions.length === regions.length
  if (allRegionsFailed || usersFailureReason !== null) {
    // 原因を握りつぶすとログを見ないと切り分けられないため、AWS が返した理由をそのまま含める
    // （認証情報が無いのか、ロールを assume できないのか、権限が足りないのかで対処が異なる）
    // メッセージは保存時に末尾が切り詰められるため、リージョンの数だけ増えるものを後ろに置く。
    // SCP で禁止しているリージョンは、それだけで中止したのでなければ原因ではない
    const failureReasons = [
      ...(usersFailureReason !== null ? [`IAM (ListUsers): ${usersFailureReason}`] : []),
      ...failedRegions
        .filter(({ deniedByScp }) => allRegionsFailed || !deniedByScp)
        .map(({ region, reason }) => `Secrets Manager (ListSecrets, ${region}): ${reason}`),
    ]
    throw new Error(
      `Failed to list AWS resources, aborting the scan without touching existing data. ${failureReasons.join(' / ')}`,
    )
  }

  // 一部のリージョンだけ失敗した場合は、ほかのリージョンの結果を反映して続ける
  for (const { region, reason, deniedByScp } of failedRegions) {
    // すべてのリージョンを調べる設定では、使わせていないリージョンが混ざるのは普通のこと。
    // 毎回 partial にならないよう、警告にはしない
    if (config.regions === AWS_ALL_REGIONS && deniedByScp) {
      collector.info(`リージョン ${region} は組織のポリシー（SCP）で利用が禁止されているため、スキャンしません`, { region })
      continue
    }
    collector.warn(
      `リージョン ${region} の Secrets Manager 取得に失敗しました（このリージョンの既存 Location は削除判定から除外）: ${reason}`,
      { region },
    )
  }

  // 一部のユーザーだけ失敗した場合は、取得できた分を書き込みつつ欠落を警告する
  // （Credential は soft-delete の対象外なので、既存データが失われることはない）
  if (accessKeyFailures > 0) {
    collector.warn(
      `IAM ユーザー ${accessKeyFailures} 件のアクセスキー取得に失敗したため、該当ユーザーのキーは今回のスキャン結果から欠落しています`,
      { failedUserCount: accessKeyFailures },
    )
  }

  // 最終使用日時の取得だけ失敗したキーは検出自体を継続するが、null が「未使用」と
  // 区別できなくなるため警告として記録する（スキャンは partial になる）
  const lastUsedLookupFailures = accessKeys.filter((key) => key.lastUsedLookupFailed).length
  if (lastUsedLookupFailures > 0) {
    collector.warn(
      `アクセスキー ${lastUsedLookupFailures} 件の最終使用日時の取得に失敗しました（該当キーの最終使用は反映されません）`,
      { lastUsedLookupFailures },
    )
  }

  // 最終使用日が取れた件数も出す。権限不足で一律 null になっていないかの手掛かりになる
  const withLastUsed = accessKeys.filter((key) => key.lastUsedAt !== null).length
  collector.info(
    `Secret ${discovered.length} 件・IAM アクセスキー ${accessKeys.length} 件を検出しました（うち ${withLastUsed} 件は最終使用日あり）`,
  )

  const ownerLabelKeys = ownerLabelKeysFromConfig(integration.config)

  return db.transaction(async (tx) => {
    const ownerDirectory = await loadOwnerDirectory(tx, organizationId, ownerLabelKeys)
    const result: ScanResult = { found: discovered.length + accessKeys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0, credentialsUpdated: 0 }
    const seenIdentifiers: string[] = []
    const labelsByIdentifier = new Map<string, OwnerLabel[]>()

    // Secrets Manager シークレット処理
    for (const secret of discovered) {
      const identifier = `aws_secrets_manager:${secret.region}:${secret.name}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      if (!secretsManagerType) continue

      const setterEmail = extractSetterEmail(secret.tags)
      labelsByIdentifier.set(identifier, toOwnerLabels(secret.tags))

      const path = `${secret.region}/${secret.name}`
      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, path)

      const outcome = await upsertScannedLocation(tx, {
        organizationId,
        integrationId,
        type: secretsManagerType,
        identifier,
        name: buildLocationName(LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, [secret.region], secret.name),
        path,
        configUrl,
        rawMetadata: secret.rawMetadata,
        setterEmail,
      })
      result[outcome]++
    }
    await applyOwnerLabels(tx, collector, {
      organizationId,
      integrationId,
      keys: ownerLabelKeys,
      directory: ownerDirectory,
      labelsByIdentifier,
    })

    // IAM Access Key 処理: Credential のみ作成（location は作成しない。キーの実態がどこに
    // 保存されているかはスキャナーでは特定できないため）
    // NOTE: Access Key の Credential は soft-delete の対象外。AWS 側でキーが削除されたことを
    // 検知しても Credential の削除判断はユーザーが行うべきため、スキャナーが行うのは
    // 作成と最終使用日時の反映のみ（用途・機密レベル等のユーザー編集項目には触れない）
    const awsAccessKeyResolved = await resolveServiceKeyType(organizationId, 'AWS', 'IAM Access Key')

    // 発行元に存在すると確認できた Credential の id（存在の同期に使う）
    const seenAccessKeyCredentialIds: string[] = []
    // 発行元での状態。状態が返らなかったキーは入れず、既存の値を残す
    const accessKeyStatusById = new Map<string, string | null>()

    if (awsAccessKeyResolved) {
      for (const accessKey of accessKeys) {
        // アクセスキー ID は AWS コンソールでも公開表示される識別子であり、
        // シークレット値（Secret Access Key）ではないため全体を格納する
        const identifierHint = accessKey.accessKeyId
        const existingCredential = await tx.query.identityCredentials.findFirst({
          where: and(
            eq(identityCredentials.organizationId, organizationId),
            eq(identityCredentials.keyTypeId, awsAccessKeyResolved.keyTypeId),
            eq(identityCredentials.identifierHint, identifierHint),
          ),
        })
        const credentialId = existingCredential?.id ?? createId()
        seenAccessKeyCredentialIds.push(credentialId)
        if (accessKey.status) accessKeyStatusById.set(credentialId, accessKey.status)

        if (!existingCredential) {
          const configUrl = `https://console.aws.amazon.com/iam/home#/users/details/${encodeURIComponent(accessKey.userName)}?section=security_credentials`
          await tx.insert(identityCredentials).values({
            id: credentialId,
            organizationId,
            serviceId: awsAccessKeyResolved.serviceId,
            keyTypeId: awsAccessKeyResolved.keyTypeId,
            // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
            name: toCredentialName(accessKey.userName),
            purpose: `AWS IAM Access Key for ${accessKey.userName}`,
            permissions: { source: 'scanner', summary: 'iam-access-key' },
            sensitivityLevel: 'high',
            identifierHint,
            configUrl,
            lastUsedAt: accessKey.lastUsedAt,
            enrichmentSource: 'scanner',
            enrichedBy: null,
          })
          result.credentialsCreated++
        } else if (shouldUpdateLastUsedAt(existingCredential.lastUsedAt, accessKey.lastUsedAt)) {
          // 最終使用日時は放置キーの判断材料なので、作成時だけでなく毎回更新する
          //（ユーザーが編集しうる purpose や機密レベルには触れない）
          await tx
            .update(identityCredentials)
            .set({ lastUsedAt: accessKey.lastUsedAt, updatedAt: new Date() })
            .where(eq(identityCredentials.id, existingCredential.id))
          result.credentialsUpdated++
        }
      }

      // IAM アクセスキーの存在と状態の同期（spec-inventory-lifecycle.md §6.1）。
      // 一部ユーザーのキー取得に失敗していれば「消えた」判定は行わない
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: awsAccessKeyResolved.keyTypeId,
        seenCredentialIds: seenAccessKeyCredentialIds,
        issuerStatusById: accessKeyStatusById,
        complete: accessKeyFailures === 0,
      })
    } else {
      collector.warn('AWS サービスが有効化されていないため、IAM アクセスキーの Credential 作成をスキップします')
    }

    // soft-delete: 今回検出されなかった location をアーカイブする（全スキャナ共通ヘルパー）。
    // 取得に失敗したリージョンの location は「見えなかっただけ」の可能性があるため除外する
    // （identifier は aws_secrets_manager:{region}:{name} 形式）
    result.deleted = await softDeleteMissingLocations(tx, {
      integrationId,
      seenIdentifiers,
      excludeConditions: failedRegions.map(({ region }) =>
        notLike(identityLocations.identifier, `aws_secrets_manager:${escapeLikePattern(region)}:%`),
      ),
    })

    result.summary = [
      {
        resource: 'aws_secrets',
        found: discovered.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
      {
        resource: 'aws_access_keys',
        found: accessKeys.length,
        credentialsCreated: result.credentialsCreated,
        credentialsUpdated: result.credentialsUpdated,
      },
    ]

    return result
  })
}
