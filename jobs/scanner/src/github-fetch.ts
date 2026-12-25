import type { App } from '@octokit/app'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'
import type { ScanLogCollector } from './scan-log-collector'
import { logScannerError } from './scanner-error'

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

export type OrgSecretsResult = {
  secrets: DiscoveredSecret[]
  /**
   * 一覧を取得できなかった（権限不足・API エラー等）。
   * true のときの 0 件は「存在しない」ではなく「見えなかった」を意味するため、
   * 呼び出し側は Organization Secret の location を soft-delete してはならない
   */
  failed: boolean
}

/**
 * Organization Secret の一覧を取得する。
 *
 * 失敗を空配列だけで返すと、呼び出し側が「0 件になった」と区別できず、既存の
 * Organization Secret の location をすべて soft-delete してしまう。リポジトリ単位の
 * 取得（failedRepoPaths）と違い引数を渡し忘れる余地を残さないよう、失敗は戻り値で返す
 */
export async function fetchOrgSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  collector?: ScanLogCollector,
): Promise<OrgSecretsResult> {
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

    return { secrets: results, failed: false }
  } catch (err) {
    logScannerError(`fetching org secrets for ${orgName}`, err, collector)
    return { secrets: [], failed: true }
  }
}

export async function fetchRepoSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
  collector?: ScanLogCollector,
  /** 取得に失敗したリポジトリ（org/repo）。soft-delete の除外に使う */
  failedRepoPaths?: Set<string>,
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
    failedRepoPaths?.add(`${orgName}/${repo.name}`)
    return []
  }
}

export async function fetchEnvSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
  collector?: ScanLogCollector,
  /** 取得に失敗したリポジトリ（org/repo）。soft-delete の除外に使う */
  failedRepoPaths?: Set<string>,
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
    failedRepoPaths?.add(`${orgName}/${repo.name}`)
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
      failedRepoPaths?.add(`${orgName}/${repo.name}`)
    }
  }
  return secrets
}

export async function fetchDeployKeys(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
  collector?: ScanLogCollector,
  /** 取得に失敗したリポジトリを記録する（Deploy Key の消失判定をスキップする根拠） */
  failedRepoPaths?: Set<string>,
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
    failedRepoPaths?.add(`${orgName}/${repo.name}`)
    return []
  }
}
