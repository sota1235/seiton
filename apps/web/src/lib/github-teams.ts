import { and, asc, eq, ne } from 'drizzle-orm'
import { App } from '@octokit/app'
import { db, integrations } from '@seiton/db'
import type { GitHubTeamInput } from '@seiton/db'
import { readGitHubCredential } from '@seiton/credentials-db/reader'
import { normalizeGitHubAppPrivateKey } from '@seiton/shared/github-private-key'

/**
 * GitHub からのチーム同期（Teams 画面の「GitHub から同期」）で使う、チーム一覧の取得。
 *
 * チームは必ず **呼び出した組織が接続している GitHub インテグレーション** の認証情報で取得する。
 * 以前はプロセス共通の環境変数（GITHUB_APP_*）の GitHub App を使っていたため、どの組織の管理者でも
 * 運営側の GitHub Organization のチームを読めた。認証情報は organizationId で引くので、
 * 読めるのは「その組織が App の秘密鍵を持ち、App がインストールされている Organization」だけになる。
 *
 * NOTE: web が保存済みの認証情報を復号するのはこの経路だけ（スキャンは scanner が行う）。
 * 復号した値はこのモジュールの外へ返さず、GitHub API の呼び出しにのみ使う。
 */

/** GitHub の一覧 API の 1 ページあたりの最大件数 */
const TEAMS_PER_PAGE = 100
/**
 * 1 つのインテグレーションから取得するページ数の上限。
 * 外部 API の応答に応じて際限なくリクエストを続けないための歯止め
 */
const MAX_TEAM_PAGES = 30

export type GitHubTeamsResult =
  | { ok: true; teams: GitHubTeamInput[] }
  /** error は利用者にそのまま表示する文言。400: 設定の不足 / 502: GitHub 側の取得失敗 */
  | { ok: false; status: 400 | 502; error: string }

/** 利用者に表示できる文言を持つエラー */
class GitHubTeamsError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 502,
  ) {
    super(message)
    this.name = 'GitHubTeamsError'
  }
}

export const GITHUB_NOT_CONNECTED_MESSAGE =
  'GitHub インテグレーションが接続されていません。Integrations 画面で GitHub を接続すると、その Organization のチームを同期できます。'

function httpStatus(err: unknown): number | null {
  if (typeof err !== 'object' || err === null || !('status' in err)) return null
  return typeof err.status === 'number' ? err.status : null
}

/**
 * GitHub API の失敗を、利用者が次に何をすればよいか分かる文言にする。
 * GitHub のエラーメッセージ（英語・内部の URL を含む）はそのまま返さず、サーバーのログにだけ残す
 */
function describeFailure(displayName: string, err: unknown): GitHubTeamsError {
  if (err instanceof GitHubTeamsError) return err

  const target = `GitHub インテグレーション「${displayName}」`
  const status = httpStatus(err)
  const message = err instanceof Error ? err.message : ''

  if (status === 403 && /not accessible by integration/i.test(message)) {
    return new GitHubTeamsError(
      `${target}の GitHub App に、チームを読み取る権限がありません。App の Organization permissions で Members を Read-only にし、Organization 側で権限のリクエストを承認してください。`,
      502,
    )
  }
  if (status === 401 || status === 404) {
    return new GitHubTeamsError(
      `${target}の認証情報で GitHub に接続できませんでした。App ID・Installation ID・Private Key が正しいか確認してください。`,
      502,
    )
  }
  return new GitHubTeamsError(
    `${target}からチームを取得できませんでした。時間をおいてもう一度お試しください。`,
    502,
  )
}

async function fetchInstallationTeams(
  app: App,
  installationId: number,
  target: string,
): Promise<GitHubTeamInput[]> {
  const octokit = await app.getInstallationOctokit(installationId)

  const { data: installation } = await octokit.request('GET /app/installations/{installation_id}', {
    installation_id: installationId,
  })

  const account = installation.account as { login?: string; type?: string } | null
  const orgName = account?.login
  if (!orgName || account?.type !== 'Organization') {
    throw new GitHubTeamsError(
      `${target}の GitHub App は、Organization 以外のアカウントにインストールされています。チームを同期するには、Organization にインストールした GitHub App を接続してください。`,
      400,
    )
  }

  const teams: GitHubTeamInput[] = []
  for (let page = 1; page <= MAX_TEAM_PAGES; page++) {
    const { data } = await octokit.request('GET /orgs/{org}/teams', {
      org: orgName,
      per_page: TEAMS_PER_PAGE,
      page,
    })

    for (const team of data) {
      teams.push({ name: team.name, description: team.description ?? null })
    }

    if (data.length < TEAMS_PER_PAGE) return teams
  }

  throw new GitHubTeamsError(
    `${target}のチームが多すぎるため（${TEAMS_PER_PAGE * MAX_TEAM_PAGES} 件以上）、取得を中止しました。`,
    502,
  )
}

async function fetchIntegrationTeams(
  integration: { id: string; displayName: string },
  organizationId: string,
): Promise<GitHubTeamInput[]> {
  const target = `GitHub インテグレーション「${integration.displayName}」`

  // 認証情報は integrationId と organizationId の両方で引く（他組織のものは読めない）
  const credential = await readGitHubCredential(integration.id, organizationId)
  if (!credential) {
    throw new GitHubTeamsError(
      `${target}に認証情報が設定されていません。詳細ページの「接続設定」で認証情報を設定してください。`,
      400,
    )
  }

  // scanner（createOctokit）と同じ正規化を通す。壊れた PEM は原因の分かる文言で止める
  const privateKey = normalizeGitHubAppPrivateKey(credential.privateKey)
  if (!privateKey) {
    throw new GitHubTeamsError(
      `${target}の秘密鍵をパースできませんでした。詳細ページの「接続設定」で認証情報を設定し直してください。`,
      400,
    )
  }

  const app = new App({ appId: credential.appId, privateKey })
  return fetchInstallationTeams(app, credential.installationId, target)
}

/**
 * 指定した組織が接続している GitHub インテグレーションから、Organization のチーム一覧を取得する。
 *
 * @param organizationId セッションから得た組織 ID（リクエストの入力から受け取らないこと）
 */
export async function loadGitHubTeams(organizationId: string): Promise<GitHubTeamsResult> {
  const githubIntegrations = await db.query.integrations.findMany({
    where: and(
      eq(integrations.organizationId, organizationId),
      eq(integrations.type, 'github'),
      // 切断済み（認証情報を削除済み）の接続は使わない
      ne(integrations.status, 'disconnected'),
    ),
    columns: { id: true, displayName: true },
    orderBy: asc(integrations.createdAt),
  })

  if (githubIntegrations.length === 0) {
    return { ok: false, status: 400, error: GITHUB_NOT_CONNECTED_MESSAGE }
  }

  // 複数の GitHub インテグレーション（複数の Organization）がある場合は名前でまとめる。
  // 同期はチーム名で重複を判定するため、同名のチームは最初の 1 件だけを残す
  const teamsByName = new Map<string, GitHubTeamInput>()
  for (const integration of githubIntegrations) {
    try {
      for (const team of await fetchIntegrationTeams(integration, organizationId)) {
        if (!teamsByName.has(team.name)) teamsByName.set(team.name, team)
      }
    } catch (err) {
      // 1 つでも取得できない接続があれば全体を失敗にする（一部だけを黙って返さない）
      if (!(err instanceof GitHubTeamsError)) {
        console.error(
          `[sync-github-teams] Failed to fetch teams (integration: ${integration.id}):`,
          err,
        )
      }
      const failure = describeFailure(integration.displayName, err)
      return { ok: false, status: failure.status, error: failure.message }
    }
  }

  return { ok: true, teams: [...teamsByName.values()] }
}
