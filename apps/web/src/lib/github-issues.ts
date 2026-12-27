import { App } from '@octokit/app'
import { Octokit } from '@octokit/core'
import type { GitHubIssuesCredentialPayload } from '@seiton/credentials-db'

/**
 * Issue を作るための GitHub API クライアント（docs/specs/spec-issue-tracker.md §5・§6）。
 *
 * 例外のメッセージは画面にそのまま出る。GitHub の応答やリクエストの中身は入れないこと
 */

const REQUEST_TIMEOUT_MS = 10_000

export type GitHubIssuesErrorCode =
  /** 接続の設定（App・権限・リポジトリ）が条件を満たさない。利用者が直せる */
  | 'INVALID_CONNECTION'
  /** GitHub に断られた。Issue は作られていない */
  | 'REJECTED'
  /** 応答がなく、Issue が作られたかどうか分からない */
  | 'UNKNOWN_RESULT'
  /** GitHub に接続できない */
  | 'UNAVAILABLE'

export class GitHubIssuesError extends Error {
  constructor(
    message: string,
    public readonly code: GitHubIssuesErrorCode,
  ) {
    super(message)
    this.name = 'GitHubIssuesError'
  }
}

type InstallationOctokit = Awaited<ReturnType<App['getInstallationOctokit']>>

/** 条件を確かめ終えた作成先。openIssueRepository だけが作る */
export type IssueRepository = {
  /** GitHub が返した正式な名前（owner/repo）。リネームされていれば今の名前になる */
  fullName: string
  octokit: InstallationOctokit
}

export type GitHubIssue = { number: number; nodeId: string; url: string; updatedAt: Date }

/** 応答が来ないまま待ち続けないよう、認証を含むすべてのリクエストに期限を付ける */
const TimeoutOctokit = Octokit.defaults({
  request: {
    fetch: (url: string, init?: RequestInit) =>
      fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
  },
})

function createApp(credential: GitHubIssuesCredentialPayload): App {
  return new App({ appId: credential.appId, privateKey: credential.privateKey, Octokit: TimeoutOctokit })
}

function httpStatus(err: unknown): number | null {
  const status = typeof err === 'object' && err !== null ? (err as { status?: unknown }).status : null
  // Octokit は通信の失敗（タイムアウト・切断）にも status 500 を付ける。どちらも 5xx として扱う
  return typeof status === 'number' ? status : null
}

/** 断られた（4xx）か。5xx や通信の失敗では、処理されたかどうか分からない */
function isRejected(err: unknown): boolean {
  const status = httpStatus(err)
  return status !== null && status >= 400 && status < 500
}

/** 接続の確認に失敗した理由を、直し方の分かる文にする */
function connectionError(err: unknown, messages: Partial<Record<number, string>>): GitHubIssuesError {
  if (err instanceof GitHubIssuesError) return err
  const status = httpStatus(err)
  const message = status === null ? undefined : messages[status]
  if (message) return new GitHubIssuesError(message, 'INVALID_CONNECTION')
  console.error('[github-issues] GitHub への接続に失敗しました', { status })
  return new GitHubIssuesError('GitHub に接続できませんでした。時間をおいてやり直してください', 'UNAVAILABLE')
}

const AUTH_FAILED_MESSAGE = 'GitHub App の認証に失敗しました。App ID と Private Key を確認してください'
const INSTALLATION_NOT_FOUND_MESSAGE = 'この Installation ID の GitHub App が見つかりません'

/** Issue の作成に要る権限だけが付いているか。スキャン用の App の使い回しもここで断る */
function assertInstallationPermissions(permissions: Record<string, string | undefined>): void {
  if (permissions['issues'] !== 'write') {
    throw new GitHubIssuesError(
      'GitHub App に Issues の Read and write 権限がありません',
      'INVALID_CONNECTION',
    )
  }
  const extra = Object.keys(permissions).filter((name) => name !== 'issues' && name !== 'metadata')
  if (extra.length > 0) {
    throw new GitHubIssuesError(
      `GitHub App に不要な権限（${extra.sort().join('、')}）が付いています。Issues と Metadata だけを付けた App を使ってください`,
      'INVALID_CONNECTION',
    )
  }
}

/**
 * App の権限と、リポジトリが非公開であることを確かめる。
 *
 * Issue には鍵の名前と設置場所を書くため、許すのは private だけ。internal は Enterprise の
 * 全員が読めるので断る。設定後に公開されることもあるため、接続時だけでなく Issue を作るたびに呼ぶ
 */
export async function openIssueRepository(
  credential: GitHubIssuesCredentialPayload,
  repository: string,
): Promise<IssueRepository> {
  const [owner = '', repo = ''] = repository.split('/')

  let octokit: InstallationOctokit
  try {
    const app = createApp(credential)
    const { data: installation } = await app.octokit.request('GET /app/installations/{installation_id}', {
      installation_id: credential.installationId,
    })
    assertInstallationPermissions(installation.permissions as Record<string, string | undefined>)
    octokit = await app.getInstallationOctokit(credential.installationId)
  } catch (err) {
    throw connectionError(err, { 401: AUTH_FAILED_MESSAGE, 404: INSTALLATION_NOT_FOUND_MESSAGE })
  }

  let data
  try {
    ;({ data } = await octokit.request('GET /repos/{owner}/{repo}', { owner, repo }))
  } catch (err) {
    const notFound = `リポジトリ ${repository} が見つかりません。名前と、GitHub App をこのリポジトリにインストールしたかを確認してください`
    throw connectionError(err, {
      401: AUTH_FAILED_MESSAGE,
      403: 'GitHub App でこのリポジトリを読めません。App が停止されていないかを確認してください',
      404: notFound,
    })
  }

  // private: true は internal でも返るため、visibility で判定する
  if (data.visibility !== 'private') {
    throw new GitHubIssuesError(
      `${data.full_name} は非公開（private）ではないため、Issue を作れません`,
      'INVALID_CONNECTION',
    )
  }
  if (data.archived) {
    throw new GitHubIssuesError(`${data.full_name} はアーカイブされているため、Issue を作れません`, 'INVALID_CONNECTION')
  }
  if (!data.has_issues) {
    throw new GitHubIssuesError(`${data.full_name} では Issues が無効になっています`, 'INVALID_CONNECTION')
  }
  return { fullName: data.full_name, octokit }
}

/** URL は応答の値を使わず組み立てる。画面のリンクになるため、github.com 以外を指さないようにする */
function toGitHubIssue(fullName: string, issue: { number: number; node_id: string; updated_at: string }): GitHubIssue {
  return {
    number: issue.number,
    nodeId: issue.node_id,
    url: `https://github.com/${fullName}/issues/${issue.number}`,
    updatedAt: new Date(issue.updated_at),
  }
}

export async function createGitHubIssue(
  repository: IssueRepository,
  content: { title: string; body: string },
): Promise<GitHubIssue> {
  const [owner = '', repo = ''] = repository.fullName.split('/')
  try {
    const { data } = await repository.octokit.request('POST /repos/{owner}/{repo}/issues', { owner, repo, ...content })
    return toGitHubIssue(repository.fullName, data)
  } catch (err) {
    console.error('[github-issues] Issue の作成に失敗しました', { status: httpStatus(err) })
    if (isRejected(err)) {
      throw new GitHubIssuesError('GitHub に Issue の作成を断られました。時間をおいてやり直してください', 'REJECTED')
    }
    throw new GitHubIssuesError(
      'GitHub の応答がなく、Issue が作られたか分かりません。もう一度「Issue を作成」を押すと、作成済みかどうかを確かめます',
      'UNKNOWN_RESULT',
    )
  }
}

/** seiton と GitHub の時計のずれを見込んで、探す範囲を広げる */
const CLOCK_SKEW_MS = 5 * 60 * 1000
const PAGE_SIZE = 100
const MAX_PAGES = 20

/**
 * 応答を受け取れなかった作成が、実際には成功していたかを調べる。
 *
 * 本文の目印は誰でも書けるため、この App が作った Issue だけを対象にする。
 * リポジトリを読めなければ（削除・移管・App の取り外し）見つからなかったものとする
 */
export async function findGitHubIssueByMarker(
  credential: GitHubIssuesCredentialPayload,
  repository: string,
  params: { marker: string; createdAfter: Date },
): Promise<GitHubIssue | null> {
  const [owner = '', repo = ''] = repository.split('/')
  const oldest = new Date(params.createdAfter.getTime() - CLOCK_SKEW_MS)

  try {
    const octokit = await createApp(credential).getInstallationOctokit(credential.installationId)
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { data } = await octokit.request('GET /repos/{owner}/{repo}/issues', {
        owner,
        repo,
        state: 'all',
        sort: 'created',
        direction: 'desc',
        since: oldest.toISOString(),
        per_page: PAGE_SIZE,
        page,
      })
      const found = data.find(
        (issue) =>
          !issue.pull_request &&
          issue.user?.type === 'Bot' &&
          String(issue.performed_via_github_app?.id) === credential.appId &&
          issue.body?.includes(params.marker),
      )
      if (found) return toGitHubIssue(repository, found)

      const last = data.at(-1)
      if (data.length < PAGE_SIZE || !last || new Date(last.created_at) < oldest) return null
    }
    return null
  } catch (err) {
    const status = httpStatus(err)
    if (status === 404 || status === 410) return null
    throw connectionError(err, { 401: AUTH_FAILED_MESSAGE })
  }
}
