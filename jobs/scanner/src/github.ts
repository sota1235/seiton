import { App } from '@octokit/app'
import { Octokit } from '@octokit/core'
import { throttling } from '@octokit/plugin-throttling'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notLike } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, resolveServiceKeyType, autoActivateForIntegration, resolveLocationType } from '@seiton/db'
import { readGitHubCredential } from '@seiton/credentials-db/reader'
import { normalizeGitHubAppPrivateKey } from '@seiton/shared/github-private-key'
import { toCredentialName } from '@seiton/shared'
import { LOCATION_TYPE_KEYS } from '@seiton/db'
import {
  type DiscoveredSecret,
  type DiscoveredDeployKey,
  type RepoInfo,
  fetchOrgSecrets,
  fetchRepoSecrets,
  fetchEnvSecrets,
  fetchDeployKeys,
} from './github-fetch'
import { logScannerError } from './scanner-error'
import { buildLocationConfigUrl } from './location-config-url'
import type { ScanLogCollector } from './scan-log-collector'
import {
  escapeLikePattern,
  softDeleteMissingLocations,
  syncCredentialPresence,
  loadIntegrationOfType,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
  upsertScannedLocation,
} from './scan-helpers'

const ThrottledOctokit = Octokit.plugin(throttling)

type DiscoveryResult = {
  secrets: DiscoveredSecret[]
  deployKeys: DiscoveredDeployKey[]
  /** Organization のシークレットの取得に失敗したか。soft-delete の除外に使う */
  orgSecretsFetchFailed: boolean
  /** シークレット取得に失敗したリポジトリ（org/repo）。soft-delete の除外に使う */
  fetchFailedRepoPaths: Set<string>
  /** Deploy Key 取得に失敗したリポジトリ。1 件でもあれば Deploy Key の消失判定を行わない */
  deployKeyFetchFailedRepoPaths: Set<string>
}

type ScanResult = BaseScanResult & { deployKeysCreated: number }

/**
 * レート制限の解除を待って再試行する待ち時間の上限（秒）。
 *
 * GitHub の primary rate limit は解除まで最長 1 時間かかる。その間 sleep して待つと、
 * ジョブの時間上限を超えるうえ、同じドレインで順番を待つ他のスキャンも止めてしまう。
 * 短い待ちで済むときだけ再試行し、長いときは失敗として返す（取得できなかった範囲は
 * 「一部失敗」として記録され、既存データは削除扱いにならない）
 */
export const MAX_RATE_LIMIT_WAIT_SECONDS = 60

/** レート制限に当たったリクエストを、解除を待って再試行するか */
export function shouldRetryAfterRateLimit(
  retryAfterSeconds: number,
  retryCount: number,
  maxRetries: number,
): boolean {
  return retryCount < maxRetries && retryAfterSeconds <= MAX_RATE_LIMIT_WAIT_SECONDS
}

type RateLimitedRequest = { method: string; url: string }

/** レート制限に当たったときの扱い（Octokit の throttling プラグインに渡す。待ち時間の単位は秒） */
export const rateLimitHandlers = {
  onRateLimit: (retryAfter: number, options: RateLimitedRequest, _octokit: unknown, retryCount: number) => {
    const retry = shouldRetryAfterRateLimit(retryAfter, retryCount, 2)
    console.warn(
      `[scanner] Rate limit hit for ${options.method} ${options.url}, ` +
        (retry
          ? `retrying after ${retryAfter}s (attempt ${retryCount + 1})`
          : `not retrying (retry after ${retryAfter}s, attempt ${retryCount + 1})`),
    )
    return retry
  },
  onSecondaryRateLimit: (retryAfter: number, options: RateLimitedRequest, _octokit: unknown, retryCount: number) => {
    const retry = shouldRetryAfterRateLimit(retryAfter, retryCount, 1)
    console.warn(
      `[scanner] Secondary rate limit hit for ${options.method} ${options.url}, ` +
        (retry ? `retrying after ${retryAfter}s` : `not retrying (retry after ${retryAfter}s)`),
    )
    return retry
  },
}

export function createOctokit(config: { appId: string; privateKey: string }) {
  // 保存済みの秘密鍵が壊れた PEM（改行の欠落・スペース化等）でも、ここで修復してから使う。
  // 修復できない場合は octokit 内部の `DECODER routines::unsupported` ではなく
  // 原因の分かるメッセージで落とす。
  const privateKey = normalizeGitHubAppPrivateKey(config.privateKey)
  if (!privateKey) {
    throw new Error(
      'GitHub App の秘密鍵をパースできませんでした。インテグレーションの認証情報を設定し直してください。',
    )
  }

  return new App({
    appId: config.appId,
    privateKey,
    Octokit: ThrottledOctokit.defaults({ throttle: rateLimitHandlers }),
  })
}

export async function fetchOrgName(app: App, installationId: number): Promise<string> {
  const octokit = await app.getInstallationOctokit(installationId)
  const { data } = await octokit.request('GET /app/installations/{installation_id}', {
    installation_id: installationId,
  })
  const account = data.account as { login?: string } | null
  return account?.login ?? `installation-${installationId}`
}

export async function discoverSecrets(
  app: App,
  installationId: number,
  orgName: string,
  collector?: ScanLogCollector,
): Promise<DiscoveryResult> {
  const octokit = await app.getInstallationOctokit(installationId)

  const orgSecrets = await fetchOrgSecrets(octokit, orgName, collector)

  const repos: RepoInfo[] = []
  try {
    let page = 1

    while (true) {
      const { data } = await octokit.request(
        'GET /installation/repositories',
        { per_page: 100, page },
      )

      for (const repo of data.repositories) {
        repos.push(repo)
      }

      if (data.repositories.length < 100) break
      page++
    }
  } catch (err) {
    // リポジトリ一覧が取れないと「対象が 0 件」と区別できず、続行すると soft-delete が
    // repo 配下の全 Location を削除済みにしてしまう。AWS スキャナと同じ方針で、
    // DB を一切触らずに中止する
    logScannerError('fetching installation repositories', err, collector)
    throw new Error(
      'Failed to list installation repositories, aborting the scan without touching existing data',
    )
  }

  const fetchFailedRepoPaths = new Set<string>()
  const deployKeyFetchFailedRepoPaths = new Set<string>()
  const perRepoResults = await Promise.all(
    repos.flatMap((repo) => [
      fetchRepoSecrets(octokit, orgName, repo, collector, fetchFailedRepoPaths),
      fetchEnvSecrets(octokit, orgName, repo, collector, fetchFailedRepoPaths),
      fetchDeployKeys(octokit, orgName, repo, collector, deployKeyFetchFailedRepoPaths),
    ]),
  )

  const secrets: DiscoveredSecret[] = [...(orgSecrets ?? [])]
  const deployKeys: DiscoveredDeployKey[] = []

  for (const item of perRepoResults.flat()) {
    if ('keyTitle' in item) {
      deployKeys.push(item as DiscoveredDeployKey)
    } else {
      secrets.push(item as DiscoveredSecret)
    }
  }

  return {
    secrets,
    deployKeys,
    orgSecretsFetchFailed: orgSecrets === null,
    fetchFailedRepoPaths,
    deployKeyFetchFailedRepoPaths,
  }
}

export async function scanGitHubIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'github', label: 'a GitHub' })

  const dbCred = await readGitHubCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('GitHub integration credential is not configured')
  }
  const config = { appId: dbCred.appId, privateKey: dbCred.privateKey, installationId: dbCred.installationId, method: dbCred.method }

  const app = createOctokit({ appId: config.appId, privateKey: config.privateKey })
  const orgName = await fetchOrgName(app, config.installationId)

  // GitHub プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'github', SYSTEM_ACTOR)

  collector.info(`GitHub インテグレーション「${integration.displayName}」をスキャンします（org: ${orgName}）`)
  const {
    secrets: discovered,
    deployKeys,
    orgSecretsFetchFailed,
    fetchFailedRepoPaths,
    deployKeyFetchFailedRepoPaths,
  } = await discoverSecrets(app, config.installationId, orgName, collector)
  collector.info(`Secret ${discovered.length} 件・Deploy Key ${deployKeys.length} 件を検出しました`)

  // 検出された locationType（プリセットの key）を組織の serviceId / typeId に解決する
  const resolvedTypes = new Map<string, { serviceId: string; typeId: string } | null>()
  for (const key of new Set(discovered.map((s) => s.locationType))) {
    const resolved = await resolveLocationType(organizationId, key)
    if (!resolved) {
      collector.warn(`Location タイプ「${key}」を解決できないため、該当する Location をスキップします`, { locationType: key })
    }
    resolvedTypes.set(key, resolved)
  }

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length, created: 0, updated: 0, deleted: 0, deployKeysCreated: 0 }
    const seenIdentifiers: string[] = []

    for (const secret of discovered) {
      const identifier = `${secret.locationType}:${secret.path}:${secret.name}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      const resolvedType = resolvedTypes.get(secret.locationType)
      if (!resolvedType) continue

      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(secret.locationType, secret.path)

      const outcome = await upsertScannedLocation(tx, {
        organizationId,
        integrationId,
        type: resolvedType,
        identifier,
        path: secret.path,
        configUrl,
        rawMetadata: secret.rawMetadata,
      })
      result[outcome]++
    }

    // Deploy key 処理: Credential を生成
    const ghDeployKeyResolved = await resolveServiceKeyType(organizationId, 'GitHub', 'Deploy Key')

    if (!ghDeployKeyResolved) {
      collector.warn('GitHub サービスが有効化されていないため、Deploy Key の Credential 作成をスキップします')
    }

    // 発行元に存在すると確認できた Credential の id（存在の同期に使う）
    const seenDeployKeyCredentialIds: string[] = []

    for (const dk of deployKeys) {
      if (!ghDeployKeyResolved) continue

      const deployKeyId = String(dk.rawMetadata['id'])
      const existingCredential = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyTypeId, ghDeployKeyResolved.keyTypeId),
          eq(identityCredentials.identifierHint, deployKeyId),
        ),
      })

      if (existingCredential) {
        seenDeployKeyCredentialIds.push(existingCredential.id)
      } else {
        const readOnly = dk.rawMetadata['read_only'] === true
        const configUrl = `https://github.com/${dk.repoPath.split('/').map(encodeURIComponent).join('/')}/settings/keys/${encodeURIComponent(deployKeyId)}`
        const credentialId = createId()
        seenDeployKeyCredentialIds.push(credentialId)
        await tx.insert(identityCredentials).values({
          id: credentialId,
          organizationId,
          serviceId: ghDeployKeyResolved.serviceId,
          keyTypeId: ghDeployKeyResolved.keyTypeId,
          // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
          name: toCredentialName(dk.keyTitle ? `${dk.repoPath}: ${dk.keyTitle}` : dk.repoPath),
          purpose: `GitHub Deploy Key for ${dk.repoPath}`,
          permissions: { source: 'scanner', summary: readOnly ? 'read-only' : 'read-write' },
          sensitivityLevel: 'medium',
          identifierHint: deployKeyId,
          configUrl,
          enrichmentSource: 'scanner',
          enrichedBy: null,
        })
        result.deployKeysCreated++
      }
    }

    // Deploy Key の存在の同期（spec-inventory-lifecycle.md §6.1）。
    // 取得に失敗したリポジトリが 1 つでもあれば「消えた」判定は行わない
    if (ghDeployKeyResolved) {
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: ghDeployKeyResolved.keyTypeId,
        seenCredentialIds: seenDeployKeyCredentialIds,
        complete: deployKeyFetchFailedRepoPaths.size === 0,
      })
    }

    // シークレット取得に失敗したリポジトリ・Organization の location は「見えなかっただけ」の可能性が
    // あるため soft-delete から除外する（identifier は
    // github_repo_secret:{org/repo}:{name} / github_env_secret:{org/repo/env}:{name} 形式）
    const excludeFailedRepos = [...fetchFailedRepoPaths].flatMap((repoPath) => [
      notLike(identityLocations.identifier, `${LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET}:${escapeLikePattern(repoPath)}:%`),
      notLike(identityLocations.identifier, `${LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET}:${escapeLikePattern(repoPath)}/%`),
    ])
    const excludeFailedOrg = orgSecretsFetchFailed
      ? [notLike(identityLocations.identifier, `${escapeLikePattern(LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET)}:%`)]
      : []

    result.deleted = await softDeleteMissingLocations(tx, {
      integrationId,
      seenIdentifiers,
      excludeConditions: [...excludeFailedRepos, ...excludeFailedOrg],
    })

    result.summary = [
      {
        resource: 'github_secrets',
        found: discovered.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
      {
        resource: 'github_deploy_keys',
        found: deployKeys.length,
        credentialsCreated: result.deployKeysCreated,
      },
    ]

    return result
  })
}
