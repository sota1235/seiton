import { NextResponse } from 'next/server'
import { z } from 'zod'
import { syncTeamsFromGitHub } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { loadGitHubTeams } from '@/lib/github-teams'

const syncAllSchema = z.object({
  mode: z.literal('all'),
})

const syncSelectedSchema = z.object({
  mode: z.literal('selected'),
  teamNames: z.array(z.string().min(1).max(50)).min(1),
})

const syncGitHubTeamsSchema = z.union([syncAllSchema, syncSelectedSchema])

/**
 * GitHub からのチーム同期。
 *
 * チーム一覧は、セッションの組織が接続している GitHub インテグレーションから取得する
 * （apps/web/src/lib/github-teams.ts）。同期するチームの内容はリクエストから受け取らず、
 * 必ずサーバー側で GitHub から取り直す（body で受け取るのは「どの名前を選んだか」だけ）。
 */
export const POST = withAuth(
  { permission: ['team', 'create'], body: syncGitHubTeamsSchema },
  async ({ organizationId, userId, body }) => {
    const loaded = await loadGitHubTeams(organizationId)
    if (!loaded.ok) {
      return NextResponse.json({ error: loaded.error }, { status: loaded.status })
    }

    const result = await syncTeamsFromGitHub({
      organizationId,
      mode: body.mode,
      gitHubTeams: loaded.teams,
      selectedTeamNames: body.mode === 'selected' ? body.teamNames : undefined,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json(result)
  },
)

export const GET = withAuth({ permission: ['team', 'create'] }, async ({ organizationId }) => {
  const loaded = await loadGitHubTeams(organizationId)
  if (!loaded.ok) {
    return NextResponse.json({ error: loaded.error }, { status: loaded.status })
  }

  return NextResponse.json({ teams: loaded.teams })
})
