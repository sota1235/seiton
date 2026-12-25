import { IAMClient } from '@aws-sdk/client-iam'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  db,
  identityCredentials,
  resolveServiceKeyType,
  autoActivateForIntegration,
  resolveLocationType,
  LOCATION_TYPE_KEYS,
} from '@seiton/db'
import {
  type DiscoveredAWSSecret,
  type DiscoveredIAMAccessKey,
  fetchSecretsManagerSecrets,
  fetchIAMUsers,
  fetchIAMAccessKeys,
} from './aws-fetch'
import { awsExternalIdForOrganization, toCredentialName } from '@seiton/shared'
import { resolveAWSSourceCredentials } from './aws-credentials'
import { mapWithConcurrency } from './concurrency'
import {
  shouldUpdateLastUsedAt,
  softDeleteMissingLocations,
  syncCredentialPresence,
  loadIntegrationOfType,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
  upsertScannedLocation,
  extractSetterEmail,
} from './scan-helpers'
import { buildLocationConfigUrl } from './location-config-url'
import type { ScanLogCollector } from './scan-log-collector'

/**
 * IAM の ListAccessKeys を同時に投げる上限。
 * IAM はレート制限が低く、ユーザー数だけ同時発行するとスロットリングで
 * アクセスキーが欠落するため、控えめな並列数に抑える
 */
const IAM_ACCESS_KEY_CONCURRENCY = 5

export type AWSIntegrationConfig = {
  roleArn: string
  region: string
}

type AWSClients = {
  iam: IAMClient
  secretsManager: SecretsManagerClient
}

type DiscoveryResult = {
  secrets: DiscoveredAWSSecret[]
  accessKeys: DiscoveredIAMAccessKey[]
  /** シークレット一覧の取得自体に失敗した（0 件だったのとは区別する） */
  secretsFailed: boolean
  /** IAM ユーザー一覧の取得自体に失敗した */
  usersFailed: boolean
  /** 失敗した API とその原因。スキャン失敗時のエラーメッセージに含める */
  failureReasons: string[]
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
  const region = typeof record['region'] === 'string' ? record['region'].trim() : ''

  if (!roleArn || !region) {
    throw new Error('AWS integration config is missing roleArn or region')
  }

  return { roleArn, region }
}

/** AssumeRole のセッション名（CloudTrail に記録される） */
const ROLE_SESSION_NAME = 'seiton-scanner'

/**
 * 指定した外部 ID でロールを AssumeRole する認証情報プロバイダを作る。
 * 呼び出すまで AWS へはアクセスしない
 */
function assumeRoleCredentials(config: AWSIntegrationConfig, externalId: string) {
  // AssumeRole の「元」になる認証情報。undefined のときは AWS SDK の
  // デフォルト認証チェーン（環境変数 / ~/.aws / web identity / ECS / EC2）が使われる
  const sourceCredentials = resolveAWSSourceCredentials(config.region)

  return fromTemporaryCredentials({
    params: {
      RoleArn: config.roleArn,
      RoleSessionName: ROLE_SESSION_NAME,
      ExternalId: externalId,
    },
    // exactOptionalPropertyTypes のため undefined を直接渡さず、ある場合だけ足す
    ...(sourceCredentials ? { masterCredentials: sourceCredentials } : {}),
    clientConfig: { region: config.region },
  })
}

/**
 * @param externalId インテグレーションを所有する組織の外部 ID（awsExternalIdForOrganization）。
 *   必ず組織から導出した値を渡すこと。他テナントのロールを引き受けない（confused deputy 対策の）要
 */
export function createAWSClients(config: AWSIntegrationConfig, externalId: string): AWSClients {
  const credentials = assumeRoleCredentials(config, externalId)

  return {
    iam: new IAMClient({ region: config.region, credentials }),
    secretsManager: new SecretsManagerClient({ region: config.region, credentials }),
  }
}

/** ロールの信頼ポリシーが外部 ID を検証していないことを表すエラー */
export class AWSExternalIdNotEnforcedError extends Error {
  constructor() {
    // スキャン履歴のエラー内容としてそのまま表示されるため、利用者が対処できる文言にする
    super(
      'IAM ロールの信頼ポリシーが外部 ID を検証していないため、スキャンを中止しました。' +
        '信頼ポリシーに sts:ExternalId の条件を追加し、接続設定に表示される外部 ID を指定してください',
    )
    this.name = 'AWSExternalIdNotEnforcedError'
  }
}

/** STS が AssumeRole を拒否したときのエラーか（信頼ポリシーの条件を満たさない場合を含む） */
function isAssumeRoleDenied(err: unknown): boolean {
  return err instanceof Error && err.name === 'AccessDenied'
}

/**
 * ロールの信頼ポリシーが、この組織の外部 ID を必須にしていることを確かめる。
 *
 * 外部 ID は、利用者が信頼ポリシーの条件に書いて初めて効く。条件の無いロールは、
 * ロール ARN を知っている他の利用者が自分のインテグレーションに登録するだけで
 * seiton 経由で読めてしまう（confused deputy）。条件が無いことは seiton の側からは
 * 見えないため、**別組織の外部 ID を付けた AssumeRole が拒否されること**を実際に試して確かめる
 * （seiton は常に所有組織の外部 ID を付けるので、他テナントのスキャンがこのロールに
 * 届くときの呼び出しはこの形になる）。
 *
 * 通ってしまうロールはスキャンしない。条件の追加は利用者にしかできないため、
 * 黙って続行すると保護されていない状態が気づかれないまま残る。
 *
 * 検証用の呼び出しは、外部 ID 以外を本番の呼び出しと同一にする（セッション名など
 * 別の条件で検証だけが拒否され、外部 ID を見ていないロールを見逃すことがないように）。
 */
export async function assertRoleRejectsForeignExternalId(
  config: AWSIntegrationConfig,
): Promise<void> {
  // 実在しない組織の外部 ID。形式は本物と同じにする（`seiton-*` のような緩い条件も検出するため）
  const foreignExternalId = awsExternalIdForOrganization(createId())

  try {
    await assumeRoleCredentials(config, foreignExternalId)()
  } catch (err) {
    if (isAssumeRoleDenied(err)) return
    // 拒否以外の失敗（認証情報が無い・STS に届かない等）では検証できていないため続行しない
    const reason = err instanceof Error ? err.message : String(err)
    throw new Error(
      `Failed to verify that the IAM role requires the external ID, aborting the scan. ${reason}`,
      { cause: err },
    )
  }

  throw new AWSExternalIdNotEnforcedError()
}

export async function discoverAWSResources(
  iam: IAMClient,
  secretsManager: SecretsManagerClient,
  region: string,
): Promise<DiscoveryResult> {
  const [secrets, users] = await Promise.all([
    fetchSecretsManagerSecrets(secretsManager, region),
    fetchIAMUsers(iam),
  ])

  const keyResults = await mapWithConcurrency(
    users.items,
    IAM_ACCESS_KEY_CONCURRENCY,
    (user) => fetchIAMAccessKeys(iam, user.userName),
  )

  return {
    secrets: secrets.items,
    accessKeys: keyResults.flatMap((r) => r.items),
    secretsFailed: secrets.failed,
    usersFailed: users.failed,
    accessKeyFailures: keyResults.filter((r) => r.failed).length,
    failureReasons: [
      ...(secrets.failed ? [`Secrets Manager (ListSecrets): ${secrets.errorMessage}`] : []),
      ...(users.failed ? [`IAM (ListUsers): ${users.errorMessage}`] : []),
    ],
  }
}


export async function scanAWSIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'aws', label: 'an AWS' })

  const config = parseAWSIntegrationConfig(integration.config)

  // 外部 ID は必ず「インテグレーションを所有する組織」から導出する（設定値や入力からは取らない）
  const externalId = awsExternalIdForOrganization(integration.organizationId)
  await assertRoleRejectsForeignExternalId(config)
  const { iam, secretsManager } = createAWSClients(config, externalId)

  // AWS プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'aws', SYSTEM_ACTOR)

  // Secrets Manager location のタイプを組織の serviceId / typeId に解決する
  const secretsManagerType = await resolveLocationType(organizationId, LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER)
  if (!secretsManagerType) {
    collector.warn('Location タイプ「aws_secrets_manager」を解決できないため、該当する Location をスキップします', { locationType: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER })
  }

  collector.info(`AWS インテグレーション「${integration.displayName}」をスキャンします（リージョン: ${config.region}）`)
  const { secrets: discovered, accessKeys, secretsFailed, usersFailed, accessKeyFailures, failureReasons } =
    await discoverAWSResources(iam, secretsManager, config.region)

  // 一覧取得そのものが失敗した場合は「対象が 0 件」と区別できないため、DB を一切触らずに中止する。
  // そのまま続けると soft-delete が全 Location を削除済みにしたうえでスキャンが成功扱いになり、
  // 権限不足やトラストポリシーの不備がインベントリの消失として表面化してしまう
  if (secretsFailed || usersFailed) {
    // 原因を握りつぶすとログを見ないと切り分けられないため、AWS が返した理由をそのまま含める
    // （認証情報が無いのか、ロールを assume できないのか、権限が足りないのかで対処が異なる）
    throw new Error(
      `Failed to list AWS resources, aborting the scan without touching existing data. ${failureReasons.join(' / ')}`,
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

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length + accessKeys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0, credentialsUpdated: 0 }
    const seenIdentifiers: string[] = []

    // Secrets Manager シークレット処理
    for (const secret of discovered) {
      const identifier = `aws_secrets_manager:${secret.region}:${secret.name}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      if (!secretsManagerType) continue

      const setterEmail = extractSetterEmail(secret.tags)

      const path = `${secret.region}/${secret.name}`
      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, path)

      const outcome = await upsertScannedLocation(tx, {
        organizationId,
        integrationId,
        type: secretsManagerType,
        identifier,
        path,
        configUrl,
        rawMetadata: secret.rawMetadata,
        setterEmail,
      })
      result[outcome]++
    }

    // IAM Access Key 処理: Credential のみ作成（location は作成しない。キーの実態がどこに
    // 保存されているかはスキャナーでは特定できないため）
    // NOTE: Access Key の Credential は soft-delete の対象外。AWS 側でキーが削除されたことを
    // 検知しても Credential の削除判断はユーザーが行うべきため、スキャナーが行うのは
    // 作成と最終使用日時の反映のみ（用途・機密レベル等のユーザー編集項目には触れない）
    const awsAccessKeyResolved = await resolveServiceKeyType(organizationId, 'AWS', 'IAM Access Key')

    // 発行元に存在すると確認できた Credential の id（存在の同期に使う）
    const seenAccessKeyCredentialIds: string[] = []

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
        if (existingCredential) seenAccessKeyCredentialIds.push(existingCredential.id)

        if (!existingCredential) {
          const configUrl = `https://console.aws.amazon.com/iam/home#/users/details/${encodeURIComponent(accessKey.userName)}?section=security_credentials`
          const credentialId = createId()
          seenAccessKeyCredentialIds.push(credentialId)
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

      // IAM アクセスキーの存在の同期（spec-inventory-lifecycle.md §6.1）。
      // 一部ユーザーのキー取得に失敗していれば「消えた」判定は行わない
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: awsAccessKeyResolved.keyTypeId,
        seenCredentialIds: seenAccessKeyCredentialIds,
        complete: accessKeyFailures === 0,
      })
    } else {
      collector.warn('AWS サービスが有効化されていないため、IAM アクセスキーの Credential 作成をスキップします')
    }

    // soft-delete: 今回検出されなかった location をアーカイブする（全スキャナ共通ヘルパー。
    // 一覧取得の失敗時はこの関数に到達する前に中止しているため、除外条件は不要）
    result.deleted = await softDeleteMissingLocations(tx, {
      integrationId,
      seenIdentifiers,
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
