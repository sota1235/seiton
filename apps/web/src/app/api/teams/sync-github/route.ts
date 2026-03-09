import { NextResponse } from 'next/server'
import { z } from 'zod'
import { App } from '@octokit/app'
import { getGitHubConfig } from '@seiton/shared'
import { syncTeamsFromGitHub } from '@seiton/db'
import type { GitHubTeamInput } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'

const syncAllSchema = z.object({
  mode: z.literal('all'),
})

const syncSelectedSchema = z.object({
  mode: z.literal('selected'),
  teamNames: z.array(z.string().min(1).max(50)).min(1),
})

const syncGitHubTeamsSchema = z.union([syncAllSchema, syncSelectedSchema])

type GitHubTeamResponse = {
  name: string
  description: string | null
  slug: string
}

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

  const allTeams: GitHubTeamResponse[] = []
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
        slug: team.slug,
      })
    }

    if (data.length < 100) break
    page++
  }

  return allTeams.map((t) => ({
    name: t.name,
    description: t.description,
  }))
}

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'team', 'create')
  if (forbidden) return forbidden

  const body = await req.json()
  const parsed = syncGitHubTeamsSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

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

  let gitHubTeams: GitHubTeamInput[]
  try {
    gitHubTeams = await fetchGitHubTeams(app, config.installationId)
  } catch (err) {
    console.error('[sync-github-teams] Failed to fetch GitHub teams:', err)
    const message = err instanceof Error ? err.message : 'Failed to fetch teams from GitHub'
    return NextResponse.json(
      { error: message },
      { status: 502 },
    )
  }

  const { organizationId, userId } = authCtx
  const data = parsed.data

  const result = await syncTeamsFromGitHub({
    organizationId,
    mode: data.mode,
    gitHubTeams,
    selectedTeamNames: data.mode === 'selected' ? data.teamNames : undefined,
    actorType: 'user',
    actorId: userId,
  })

  return NextResponse.json(result)
})

export const GET = withAuth(async (_req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'team', 'create')
  if (forbidden) return forbidden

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

  let gitHubTeams: GitHubTeamInput[]
  try {
    gitHubTeams = await fetchGitHubTeams(app, config.installationId)
  } catch (err) {
    console.error('[sync-github-teams] Failed to fetch GitHub teams:', err)
    const message = err instanceof Error ? err.message : 'Failed to fetch teams from GitHub'
    return NextResponse.json(
      { error: message },
      { status: 502 },
    )
  }

  return NextResponse.json({ teams: gitHubTeams })
})
