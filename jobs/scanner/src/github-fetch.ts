import type { App } from '@octokit/app'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'
import type { ScanLogCollector } from './scan-log-collector'

// gRPC ステータスコード (Google Cloud SDK が使用)
const GRPC_PERMISSION_DENIED = 7
const GRPC_NOT_FOUND = 5
const GRPC_UNAUTHENTICATED = 16

export function classifyScannerError(err: unknown): { status: number | null; message: string; isPermissionError: boolean } {
  if (typeof err !== 'object' || err === null) {
    return { status: null, message: String(err), isPermissionError: false }
  }

  // gaxios 等は Error でないオブジェクトで reject することがあるため message プロパティも見る
  const message =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : String(err)

  // HTTP ステータスコード (GitHub Octokit / googleapis REST)
  if ('status' in err && typeof (err as { status: unknown }).status === 'number') {
    const status = (err as { status: number }).status
    return { status, message, isPermissionError: status === 403 || status === 404 }
  }

  // AWS SDK v3 は status / code を持たず、$metadata.httpStatusCode に HTTP ステータスを入れる。
  // ここで拾わないと AccessDeniedException が「Unexpected error」に落ちて権限不足と区別できない
  if ('$metadata' in err) {
    const metadata = (err as { $metadata: unknown }).$metadata
    if (typeof metadata === 'object' && metadata !== null) {
      const httpStatusCode = (metadata as { httpStatusCode?: unknown }).httpStatusCode
      if (typeof httpStatusCode === 'number') {
        return {
          status: httpStatusCode,
          message,
          isPermissionError: httpStatusCode === 403 || httpStatusCode === 404,
        }
      }
    }
  }

  // gRPC ステータスコード (Google Cloud @google-cloud/* SDK)
  if ('code' in err && typeof (err as { code: unknown }).code === 'number') {
    const code = (err as { code: number }).code
    const isPermission = code === GRPC_PERMISSION_DENIED || code === GRPC_NOT_FOUND || code === GRPC_UNAUTHENTICATED
    return { status: code, message, isPermissionError: isPermission }
  }

  return { status: null, message, isPermissionError: false }
}

export function logScannerError(context: string, err: unknown, collector?: ScanLogCollector): void {
  const { status, message, isPermissionError } = classifyScannerError(err)
  const line = isPermissionError
    ? `Permission error (code ${status}) ${context}: ${message}`
    : status !== null
      ? `Error (code ${status}) ${context}: ${message}`
      : `Unexpected error ${context}: ${message}`

  // collector があれば scan_log_entries に記録する（console 出力も collector が担う）。
  // ここに来る失敗はいずれもスキャンを続行する部分失敗のため warn として記録し、
  // スキャン全体のステータスを partial にする
  if (collector) {
    collector.warn(line, { context, ...(status !== null ? { status } : {}) })
    return
  }

  if (isPermissionError) {
    console.warn(`[scanner] ${line}`)
  } else {
    console.error(`[scanner] ${line}`)
  }
}

export type DiscoveredSecret = {
  name: string
  path: string
  locationType:
    | typeof LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET
    | typeof LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET
    | typeof LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET
  rawMetadata: Record<string, unknown>
}

export type DiscoveredDeployKey = {
  keyTitle: string
  repoPath: string
  rawMetadata: Record<string, unknown>
}

export type RepoInfo = { name: string; full_name: string }

export type InstallationOctokit = Awaited<ReturnType<App['getInstallationOctokit']>>

export async function fetchOrgSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  collector?: ScanLogCollector,
): Promise<DiscoveredSecret[]> {
  try {
    const results: DiscoveredSecret[] = []
    let page = 1

    while (true) {
      const { data } = await octokit.request(
        'GET /orgs/{org}/actions/secrets',
        { org: orgName, per_page: 100, page },
      )

      for (const secret of data.secrets) {
        results.push({
          name: secret.name,
          path: orgName,
          locationType: LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET,
          rawMetadata: {
            name: secret.name,
            visibility: secret.visibility,
            created_at: secret.created_at,
            updated_at: secret.updated_at,
            selected_repositories_url: secret.selected_repositories_url,
          },
        })
      }

      if (data.secrets.length < 100) break
      page++
    }

    return results
  } catch (err) {
    logScannerError(`fetching org secrets for ${orgName}`, err, collector)
    return []
  }
}

export async function fetchRepoSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
  collector?: ScanLogCollector,
): Promise<DiscoveredSecret[]> {
  try {
    const results: DiscoveredSecret[] = []
    let page = 1

    while (true) {
      const { data } = await octokit.request(
        'GET /repos/{owner}/{repo}/actions/secrets',
        { owner: orgName, repo: repo.name, per_page: 100, page },
      )

      for (const secret of data.secrets) {
        results.push({
          name: secret.name,
          path: `${orgName}/${repo.name}`,
          locationType: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET,
          rawMetadata: {
            name: secret.name,
            repo: repo.name,
            repo_full_name: repo.full_name,
            created_at: secret.created_at,
            updated_at: secret.updated_at,
          },
        })
      }

      if (data.secrets.length < 100) break
      page++
    }

    return results
  } catch (err) {
    logScannerError(`fetching repo secrets for ${orgName}/${repo.name}`, err, collector)
    return []
  }
}

export async function fetchEnvSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
  collector?: ScanLogCollector,
): Promise<DiscoveredSecret[]> {
  const environments: { name: string }[] = []
  try {
    let page = 1

    while (true) {
      const { data } = await octokit.request(
        'GET /repos/{owner}/{repo}/environments',
        { owner: orgName, repo: repo.name, per_page: 100, page },
      )

      for (const env of data.environments ?? []) {
        environments.push(env)
      }

      if ((data.environments ?? []).length < 100) break
      page++
    }
  } catch (err) {
    logScannerError(`fetching environments for ${orgName}/${repo.name}`, err, collector)
    return []
  }

  const secrets: DiscoveredSecret[] = []
  for (const env of environments) {
    try {
      let page = 1

      while (true) {
        const { data } = await octokit.request(
          'GET /repos/{owner}/{repo}/environments/{environment_name}/secrets',
          { owner: orgName, repo: repo.name, environment_name: env.name, per_page: 100, page },
        )

        for (const secret of data.secrets) {
          secrets.push({
            name: secret.name,
            path: `${orgName}/${repo.name}/${env.name}`,
            locationType: LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET,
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

        if (data.secrets.length < 100) break
        page++
      }
    } catch (err) {
      logScannerError(`fetching env secrets for ${orgName}/${repo.name}/${env.name}`, err, collector)
    }
  }
  return secrets
}

export async function fetchDeployKeys(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
  collector?: ScanLogCollector,
): Promise<DiscoveredDeployKey[]> {
  try {
    const results: DiscoveredDeployKey[] = []
    let page = 1

    while (true) {
      const { data } = await octokit.request(
        'GET /repos/{owner}/{repo}/keys',
        { owner: orgName, repo: repo.name, per_page: 100, page },
      )

      for (const key of data) {
        results.push({
          keyTitle: key.title,
          repoPath: `${orgName}/${repo.name}`,
          rawMetadata: {
            id: key.id,
            title: key.title,
            read_only: key.read_only,
            created_at: key.created_at,
            verified: key.verified,
          },
        })
      }

      if (data.length < 100) break
      page++
    }

    return results
  } catch (err) {
    logScannerError(`fetching deploy keys for ${orgName}/${repo.name}`, err, collector)
    return []
  }
}
