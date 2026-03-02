import type { App } from '@octokit/app'

export type DiscoveredSecret = {
  name: string
  path: string
  locationType: 'github_org_secret' | 'github_repo_secret' | 'github_env_secret'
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
): Promise<DiscoveredSecret[]> {
  try {
    const { data } = await octokit.request(
      'GET /orgs/{org}/actions/secrets',
      { org: orgName, per_page: 100 },
    )
    return data.secrets.map((secret) => ({
      name: secret.name,
      path: orgName,
      locationType: 'github_org_secret' as const,
      rawMetadata: {
        name: secret.name,
        visibility: secret.visibility,
        created_at: secret.created_at,
        updated_at: secret.updated_at,
        selected_repositories_url: secret.selected_repositories_url,
      },
    }))
  } catch (err) {
    console.warn(`[scanner] Failed to fetch org secrets for ${orgName}:`, err)
    return []
  }
}

export async function fetchRepoSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
): Promise<DiscoveredSecret[]> {
  try {
    const { data } = await octokit.request(
      'GET /repos/{owner}/{repo}/actions/secrets',
      { owner: orgName, repo: repo.name, per_page: 100 },
    )
    return data.secrets.map((secret) => ({
      name: secret.name,
      path: `${orgName}/${repo.name}`,
      locationType: 'github_repo_secret' as const,
      rawMetadata: {
        name: secret.name,
        repo: repo.name,
        repo_full_name: repo.full_name,
        created_at: secret.created_at,
        updated_at: secret.updated_at,
      },
    }))
  } catch (err) {
    console.warn(`[scanner] Failed to fetch repo secrets for ${orgName}/${repo.name}:`, err)
    return []
  }
}

export async function fetchEnvSecrets(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
): Promise<DiscoveredSecret[]> {
  let environments: { name: string }[]
  try {
    const { data } = await octokit.request(
      'GET /repos/{owner}/{repo}/environments',
      { owner: orgName, repo: repo.name },
    )
    environments = data.environments ?? []
  } catch (err) {
    console.warn(`[scanner] Failed to fetch environments for ${orgName}/${repo.name}:`, err)
    return []
  }

  const secrets: DiscoveredSecret[] = []
  for (const env of environments) {
    try {
      const { data } = await octokit.request(
        'GET /repos/{owner}/{repo}/environments/{environment_name}/secrets',
        { owner: orgName, repo: repo.name, environment_name: env.name, per_page: 100 },
      )
      for (const secret of data.secrets) {
        secrets.push({
          name: secret.name,
          path: `${orgName}/${repo.name}/${env.name}`,
          locationType: 'github_env_secret' as const,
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
    } catch (err) {
      console.warn(`[scanner] Failed to fetch env secrets for ${orgName}/${repo.name}/${env.name}:`, err)
    }
  }
  return secrets
}

export async function fetchDeployKeys(
  octokit: InstallationOctokit,
  orgName: string,
  repo: RepoInfo,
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
    console.warn(`[scanner] Failed to fetch deploy keys for ${orgName}/${repo.name}:`, err)
    return []
  }
}
