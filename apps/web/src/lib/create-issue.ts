import {
  beginIssueLink,
  completeIssueLink,
  discardCreatingIssueLink,
  findActiveIssueLink,
  findIssueIntegration,
  getIssueLabelsForSubject,
  getIssueTasksForSubject,
  toIssueLinkSummary,
  type HumanActor,
  type IssueLinkSummary,
  type IssueSubject,
} from '@seiton/db'
import { ISSUE_INTEGRATION_TYPE } from '@seiton/shared'
import type { GitHubIssuesCredentialPayload } from '@seiton/credentials-db'
import { readGitHubIssuesCredential } from '@seiton/credentials-db/reader'
import {
  CREATING_TIMEOUT_MS,
  GitHubIssuesError,
  createGitHubIssue,
  findGitHubIssueByMarker,
  issueMarker,
  openIssueRepository,
  type GitHubIssue,
} from '@seiton/github-issues'
import { buildIssueContent } from './issue-content'
import { getWebUrl } from './web-url'

export class CreateIssueError extends Error {
  constructor(
    message: string,
    /** NOT_CONNECTED は接続全体の問題で、ほかの対象でも失敗する */
    public readonly code: 'NOT_CREATABLE' | 'NOT_CONNECTED' = 'NOT_CREATABLE',
  ) {
    super(message)
    this.name = 'CreateIssueError'
  }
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
  if (!integration) throw new CreateIssueError('GitHub Issues が接続されていません', 'NOT_CONNECTED')
  const credential = await readGitHubIssuesCredential(integration.id, organizationId)
  const repositoryName = (integration.config as Record<string, unknown>)['issueRepository']
  if (!credential || typeof repositoryName !== 'string') {
    throw new CreateIssueError('GitHub Issues の認証情報が設定されていません', 'NOT_CONNECTED')
  }

  const save = async (linkId: string, issue: GitHubIssue): Promise<IssueLinkSummary> => {
    const link = await completeIssueLink({ organizationId, linkId, issue, actor })
    // 作成している間に接続が切断されると、Issue はできていても紐付けは終わっている
    if (link?.endedAt) {
      throw new CreateIssueError(
        `Issue #${issue.number} は作成されましたが、その間に GitHub Issues が切断されたため紐付けられませんでした`,
        'NOT_CONNECTED',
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

  const labels = await getIssueLabelsForSubject({
    organizationId,
    integrationType: ISSUE_INTEGRATION_TYPE,
    subject,
  })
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
    issue = await createGitHubIssue(repository, { ...buildIssueContent({ linkId, subject, tasks, webUrl }), labels })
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
