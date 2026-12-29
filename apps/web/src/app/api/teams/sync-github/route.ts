import { NextResponse } from 'next/server'
import { z } from 'zod'
import { App } from '@octokit/app'
import { getGitHubConfig } from '@seiton/shared'
import { syncTeamsFromGitHub } from '@seiton/db'
import type { GitHubTeamInput } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const syncAllSchema = z.object({
  mode: z.literal('all'),
})

/**
 * GitHub が返したチーム名と照合するだけの値の上限。保存するときは teams.name の長さに切り詰めるので、
 * その長さ（50 文字）で断らない。断ると、長い名前のチームを選んだだけで全体が失敗する
 */
const GITHUB_TEAM_NAME_MAX_LENGTH = 500

const syncSelectedSchema = z.object({
  mode: z.literal('selected'),
  teamNames: z.array(z.string().min(1).max(GITHUB_TEAM_NAME_MAX_LENGTH)).min(1),
})

const syncGitHubTeamsSchema = z.union([syncAllSchema, syncSelectedSchema])

async function fetchGitHubTeams(app: App, installationId: number): Promise<GitHubTeamInput[]> {
  const octokit = await app.getInstallationOctokit(installationId)

  const { data: installation } = await octokit.request('GET /app/installations/{installation_id}', {
    installation_id: installationId,
  })

  const account = installation.account as { login?: string; type?: string } | null
  const orgName = account?.login

  if (!orgName) {
    throw new Error('GitHub App installation is not associated with an account')
  }

  if (account?.type !== 'Organization') {
    throw new Error(
      `GitHub App is installed on a ${account?.type ?? 'unknown'} account "${orgName}", not an Organization. Team sync requires an Organization account.`,
    )
  }

  const allTeams: GitHubTeamInput[] = []
  let page = 1

  while (true) {
    const { data } = await octokit.request('GET /orgs/{org}/teams', {
      org: orgName,
      per_page: 100,
      page,
    })

    for (const team of data) {
      allTeams.push({
        name: team.name,
        description: team.description ?? null,
      })
    }

    if (data.length < 100) break
    page++
  }

  return allTeams
}

/**
 * GitHub App の設定を読み、インストール先 Organization のチーム一覧を取得する。
 * 設定がなければ 400、GitHub API に失敗すれば 502 のレスポンスを返す。
 */
async function loadGitHubTeams(): Promise<GitHubTeamInput[] | NextResponse> {
  const config = getGitHubConfig()
  if (!config) {
    return NextResponse.json(
      { error: 'GitHub integration is not configured' },
      { status: 400 },
    )
  }

  const app = new App({
    appId: config.appId,
    privateKey: config.privateKey.replace(/\\n/g, '\n'),
  })

  try {
    return await fetchGitHubTeams(app, config.installationId)
  } catch (err) {
    console.error('[sync-github-teams] Failed to fetch GitHub teams:', err)
    const message = err instanceof Error ? err.message : 'Failed to fetch teams from GitHub'
    return NextResponse.json(
      { error: message },
      { status: 502 },
    )
  }
}

export const POST = withAuth(
  { sessionOnly: true, permission: ['team', 'create'], body: syncGitHubTeamsSchema },
  async ({ organizationId, actor, body }) => {
    const gitHubTeams = await loadGitHubTeams()
    if (gitHubTeams instanceof NextResponse) return gitHubTeams

    const result = await syncTeamsFromGitHub({
      organizationId,
      mode: body.mode,
      gitHubTeams,
      selectedTeamNames: body.mode === 'selected' ? body.teamNames : undefined,
      actor,
    })

    return NextResponse.json(result)
  },
)

export const GET = withAuth({ permission: ['team', 'create'] }, async () => {
  const gitHubTeams = await loadGitHubTeams()
  if (gitHubTeams instanceof NextResponse) return gitHubTeams

  return NextResponse.json({ teams: gitHubTeams })
})
