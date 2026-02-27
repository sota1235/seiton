import { NextResponse } from 'next/server'
import { App } from '@octokit/app'
import { getGitHubConfig } from '@seiton/shared'
import { auth } from '@/lib/auth'

export async function GET() {
  const session = await auth()
  if (!session?.user?.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const config = getGitHubConfig()
  if (!config) {
    return NextResponse.json({ connected: false })
  }

  try {
    const app = new App({
      appId: config.appId,
      privateKey: config.privateKey.replace(/\\n/g, '\n'),
    })

    const octokit = await app.getInstallationOctokit(config.installationId)

    const [appResponse, installationResponse] = await Promise.all([
      app.octokit.request('GET /app'),
      octokit.request('GET /app/installations/{installation_id}', {
        installation_id: config.installationId,
      }),
    ])

    const appData = appResponse.data
    const installationData = installationResponse.data
    const account = installationData.account as { login?: string; avatar_url?: string } | null

    return NextResponse.json({
      connected: true,
      appName: appData?.name ?? null,
      appSlug: appData?.slug ?? null,
      orgName: account?.login ?? null,
      orgAvatarUrl: account?.avatar_url ?? null,
    })
  } catch (err) {
    console.error('[app-info] Failed to fetch GitHub App info:', err)
    return NextResponse.json(
      { connected: true, error: 'Failed to fetch GitHub App info' },
      { status: 500 },
    )
  }
}
