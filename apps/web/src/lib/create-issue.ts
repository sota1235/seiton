import {
  beginIssueLink,
  completeIssueLink,
  discardCreatingIssueLink,
  findActiveIssueLink,
  findIssueIntegration,
  getIssueTasksForSubject,
  toIssueLinkSummary,
  type HumanActor,
  type IssueLinkSummary,
  type IssueSubject,
} from '@seiton/db'
import type { GitHubIssuesCredentialPayload } from '@seiton/credentials-db'
import { readGitHubIssuesCredential } from '@seiton/credentials-db/reader'
import {
  GitHubIssuesError,
  createGitHubIssue,
  findGitHubIssueByMarker,
  openIssueRepository,
  type GitHubIssue,
} from './github-issues'
import { buildIssueContent, issueMarker } from './issue-content'

/** 応答を受け取れなかった作成を、失敗とみなすまでの時間 */
const CREATING_TIMEOUT_MS = 10 * 60 * 1000

export class CreateIssueError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CreateIssueError'
  }
}

/** Issue に載せる seiton の URL。リクエストのホスト名は書き換えられるため使わない */
function getWebUrl(): string {
  const url = process.env['AUTH_URL'] ?? process.env['NEXTAUTH_URL']
  if (!url) throw new Error('AUTH_URL is not configured')
  return new URL(url).origin
}

/**
 * 要対応の対象から Issue を作り、紐付ける（docs/specs/spec-issue-tracker.md §6）。
 *
 * GitHub で作成できたのに応答を受け取れないことがあるため、先に `creating` の行を入れ、
 * 次に呼ばれたときに GitHub を調べて引き取る。すでに紐付いていれば、その Issue を返す
 */
export async function createIssueForSubject(params: {
  organizationId: string
  subject: IssueSubject
  actor: HumanActor
}): Promise<IssueLinkSummary> {
  const { organizationId, subject, actor } = params
  const webUrl = getWebUrl()

  const integration = await findIssueIntegration(organizationId)
  if (!integration) throw new CreateIssueError('GitHub Issues が接続されていません')
  const credential = await readGitHubIssuesCredential(integration.id, organizationId)
  const repositoryName = (integration.config as Record<string, unknown>)['issueRepository']
  if (!credential || typeof repositoryName !== 'string') {
    throw new CreateIssueError('GitHub Issues の認証情報が設定されていません')
  }

  const save = async (linkId: string, issue: GitHubIssue): Promise<IssueLinkSummary> => {
    const link = await completeIssueLink({ organizationId, linkId, issue, actor })
    // 作成している間に接続が切断されると、Issue はできていても紐付けは終わっている
    if (link?.endedAt) {
      throw new CreateIssueError(
        `Issue #${issue.number} は作成されましたが、その間に GitHub Issues が切断されたため紐付けられませんでした`,
      )
    }
    const summary = link && toIssueLinkSummary(link)
    if (!summary) throw new CreateIssueError('Issue の紐付けが変更されました。画面を読み込み直してください')
    return summary
  }

  const existing = await findActiveIssueLink(organizationId, subject)
  if (existing) {
    const summary = toIssueLinkSummary(existing)
    if (summary) return summary
    const adopted = await reconcile(credential, existing)
    if (adopted) return save(existing.id, adopted)
    await discardCreatingIssueLink(organizationId, existing.id)
  }

  const tasks = await getIssueTasksForSubject(organizationId, subject)
  if (tasks.length === 0) {
    throw new CreateIssueError('対応が必要なタスクはもうありません。画面を読み込み直してください')
  }

  const repository = await openIssueRepository(credential, repositoryName)
  const { id: linkId } = await beginIssueLink({
    organizationId,
    integrationId: integration.id,
    subject,
    container: repository.fullName,
    actor,
  })

  let issue: GitHubIssue
  try {
    issue = await createGitHubIssue(repository, buildIssueContent({ linkId, subject, tasks, webUrl }))
  } catch (err) {
    // 作られていないと分かったときだけ消す。分からなければ残し、次に押されたときに調べる
    if (err instanceof GitHubIssuesError && err.code === 'REJECTED') {
      await discardCreatingIssueLink(organizationId, linkId)
    }
    throw err
  }
  return save(linkId, issue)
}

/** `creating` のまま残った行の Issue を探す。作られていないとみなせれば null を返す */
async function reconcile(
  credential: GitHubIssuesCredentialPayload,
  link: { id: string; externalContainer: string; createdAt: Date },
): Promise<GitHubIssue | null> {
  const found = await findGitHubIssueByMarker(credential, link.externalContainer, {
    marker: issueMarker(link.id),
    createdAfter: link.createdAt,
  })
  // 作成の直後は、別のリクエストが処理中か、GitHub の一覧にまだ出ていないことがある
  if (!found && Date.now() - link.createdAt.getTime() < CREATING_TIMEOUT_MS) {
    throw new CreateIssueError('Issue を作成できたか確認しています。10 分ほどおいてからやり直してください')
  }
  return found
}
