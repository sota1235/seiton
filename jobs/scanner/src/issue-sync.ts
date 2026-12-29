import {
  completeIssueLink,
  discardCreatingIssueLink,
  endIssueLink,
  findActiveIssueLinkById,
  findResolvedIssueLinkIds,
  listActiveIssueLinks,
  listIssueSyncTargets,
  markIssuesUnavailable,
  recordIssueLinkError,
  saveIssueStates,
  setIssueSyncError,
  type IssueLink,
} from '@seiton/db'
import { describeError } from '@seiton/shared/describe-error'
import { readGitHubIssuesCredential } from '@seiton/credentials-db/reader'
import {
  CREATING_TIMEOUT_MS,
  GitHubIssuesError,
  closeGitHubIssue,
  commentOnPrivateGitHubIssue,
  findGitHubIssueByMarker,
  getGitHubIssue,
  issueMarker,
  listUpdatedGitHubIssues,
  openIssuesClient,
  type GitHubIssueState,
  type InstallationOctokit,
} from '@seiton/github-issues'
import { SYSTEM_ACTOR } from './scan-helpers'

/**
 * 外部の Issue との同期（docs/specs/spec-issue-tracker.md §7）。
 *
 * 進み具合は Issue を、解消したかどうかは seiton を正とする。取得に失敗したときは、
 * 解消・完了のどちらとも判定しない
 */

/** 前回の取得から戻す時間。GitHub との時計のずれと、取得中の更新を拾うため */
const CURSOR_OVERLAP_MS = 5 * 60 * 1000
/** これより長く取得できていない Issue は個別に確かめる。移管・削除された Issue は一覧に出ない */
const STALE_MS = 24 * 60 * 60 * 1000

const RESOLVED_COMMENT = 'seiton で対応が必要な状態の解消を確認したため、この Issue を閉じました。'
const SUBJECT_DELETED_COMMENT =
  'この Issue の対象の記録が seiton から削除されたため、同期を終えました。鍵が失効したとは限らないため、Issue は開いたままにしています。'

type Target = Awaited<ReturnType<typeof listIssueSyncTargets>>[number]
type Credential = NonNullable<Awaited<ReturnType<typeof readGitHubIssuesCredential>>>

export type IssueSyncResult = {
  /** 同期した接続の数 */
  synced: number
  /** 一部でも失敗した接続の数 */
  failed: number
  /** 前の同期がまだ動いていたため、何もしなかった */
  skipped: boolean
}

let running = false

export async function syncIssues(): Promise<IssueSyncResult> {
  if (running) return { synced: 0, failed: 0, skipped: true }
  running = true
  try {
    let synced = 0
    let failed = 0
    for (const target of await listIssueSyncTargets()) {
      // 1 つの接続の失敗で、ほかの接続を止めない
      try {
        await syncIntegration(target)
        await setIssueSyncError(target, null)
        synced++
      } catch (err) {
        failed++
        console.error(`[issue-sync] Failed — integration: ${target.integrationId}`, describeError(err))
        await setIssueSyncError(target, errorMessage(err)).catch((saveErr: unknown) => {
          console.error(`[issue-sync] Failed to save the error — integration: ${target.integrationId}`, describeError(saveErr))
        })
      }
    }
    return { synced, failed, skipped: false }
  } finally {
    running = false
  }
}

/** 画面に出す文。想定外の例外には内部の情報が含まれうるため、そのまま出さない */
function errorMessage(err: unknown): string {
  return err instanceof GitHubIssuesError ? err.message : '同期中にエラーが発生しました'
}

async function syncIntegration(target: Target): Promise<void> {
  const credential = await readGitHubIssuesCredential(target.integrationId, target.organizationId)
  if (!credential) throw new GitHubIssuesError('認証情報が設定されていません', 'INVALID_CONNECTION')
  const octokit = await openIssuesClient(credential)

  // 読めないリポジトリがあっても、ほかのリポジトリの同期は続ける
  const errors: unknown[] = []
  for (const link of await listActiveIssueLinks(target)) {
    if (link.status !== 'creating') continue
    try {
      await reconcileCreatingLink(target, credential, link)
    } catch (err) {
      errors.push(err)
    }
  }

  const links = await listActiveIssueLinks(target)
  const repositories = new Set(links.filter(isCreated).map((link) => link.externalContainer))
  for (const repository of repositories) {
    try {
      await syncRepository({ target, octokit, repository })
    } catch (err) {
      errors.push(err)
    }
  }
  if (errors.length > 0) throw errors[0]
}

type CreatedLink = IssueLink & { externalId: string }

function isCreated(link: IssueLink): link is CreatedLink {
  return link.status !== 'creating' && link.externalId !== null
}

/** 作成の成否が分からないまま残った行を、GitHub を調べて引き取るか消す */
async function reconcileCreatingLink(target: Target, credential: Credential, link: IssueLink): Promise<void> {
  const { organizationId } = target
  // 作成の処理がまだ続いているかもしれない
  if (Date.now() - link.createdAt.getTime() < CREATING_TIMEOUT_MS) return
  const issue = await findGitHubIssueByMarker(credential, link.externalContainer, {
    marker: issueMarker(link.id),
    createdAfter: link.createdAt,
  })
  if (issue) await completeIssueLink({ organizationId, linkId: link.id, issue, actor: SYSTEM_ACTOR })
  else await discardCreatingIssueLink(organizationId, link.id)
}

type RepositoryContext = { target: Target; octokit: InstallationOctokit; repository: string }

async function listRepositoryLinks({ target, repository }: RepositoryContext): Promise<CreatedLink[]> {
  const links = await listActiveIssueLinks(target)
  return links.filter(isCreated).filter((link) => link.externalContainer === repository)
}

async function syncRepository(context: RepositoryContext): Promise<void> {
  await pullIssueStates(context)
  await endFinishedLinks(context)
}

/** 番号だけでは、移管や作り直しで別の Issue を指すことがあるため、node ID も比べる */
function isSameIssue(link: CreatedLink, issue: GitHubIssueState): boolean {
  return String(issue.number) === link.externalId && issue.nodeId === link.externalNodeId
}

/** Issue → seiton: 状態と担当者を取り込む */
async function pullIssueStates(context: RepositoryContext): Promise<void> {
  const { target: { organizationId }, octokit, repository } = context
  const syncedAt = new Date()
  const links = await listRepositoryLinks(context)

  // 最後に成功した取得の時刻。まだ一度も取得していなければ、一覧は使わず個別に取得する
  const lastSyncedAt = Math.max(0, ...links.map((link) => link.lastSyncedAt?.getTime() ?? 0))
  let isListComplete = true
  if (lastSyncedAt > 0) {
    const issues = await listUpdatedGitHubIssues(octokit, repository, new Date(lastSyncedAt - CURSOR_OVERLAP_MS))
    if (issues === 'not_found') {
      await markIssuesUnavailable(organizationId, links.map((link) => link.id))
      return
    }
    if (issues === 'too_many') {
      isListComplete = false
    } else {
      const states = links.flatMap((link) => {
        const issue = issues.find((candidate) => isSameIssue(link, candidate))
        return issue ? [{ linkId: link.id, ...issue }] : []
      })
      await saveIssueStates({ organizationId, states, syncedAt })
    }
  }

  // 一覧を取得できていないときに一部だけ保存すると、次の起点が進んで残りの更新を取りこぼす。最後にまとめて保存する
  const pending: Parameters<typeof saveIssueStates>[0]['states'] = []
  const staleBefore = syncedAt.getTime() - STALE_MS
  for (const link of isListComplete ? await listRepositoryLinks(context) : links) {
    const isFresh = link.lastSyncedAt !== null && link.lastSyncedAt.getTime() > staleBefore
    if (isListComplete && isFresh && link.status !== 'unavailable') continue
    await withLinkError(organizationId, link, async () => {
      const issue = await getGitHubIssue(octokit, repository, Number(link.externalId))
      if (issue && isSameIssue(link, issue)) {
        const state = { linkId: link.id, ...issue }
        if (isListComplete) await saveIssueStates({ organizationId, states: [state], syncedAt })
        else pending.push(state)
      } else {
        await markIssuesUnavailable(organizationId, [link.id])
      }
    })
  }
  await saveIssueStates({ organizationId, states: pending, syncedAt })
}

/** seiton → Issue: 解消した対象の Issue を閉じ、対象が削除されたものは同期だけを終える */
async function endFinishedLinks(context: RepositoryContext): Promise<void> {
  const { target: { organizationId } } = context
  const links = await listRepositoryLinks(context)
  const resolvedIds = await findResolvedIssueLinkIds(organizationId, links)

  for (const link of links) {
    if (!isSubjectDeleted(link) && !resolvedIds.has(link.id)) continue
    await withLinkError(organizationId, link, () => endLink(context, link))
  }
}

function isSubjectDeleted(link: IssueLink): boolean {
  return link.credentialId === null && link.locationId === null
}

async function endLink(
  { target: { organizationId }, octokit, repository }: RepositoryContext,
  link: CreatedLink,
): Promise<void> {
  const number = Number(link.externalId)
  // 書き込む直前に、同じ Issue がまだ開いていて、人が紐付けを外していないことを確かめる
  const issue = link.status === 'open' ? await getGitHubIssue(octokit, repository, number) : null
  const isWritable = issue !== null && issue.isOpen && isSameIssue(link, issue)
  const current = await findActiveIssueLinkById(organizationId, link.id)
  if (!current) return
  // 判定している間に記録が削除されると、タスクもなくなる。解消と取り違えて閉じない
  const reason = isSubjectDeleted(current) ? 'subject_deleted' : 'resolved'

  const isIssueClosed = isWritable && reason === 'resolved' && (await closeGitHubIssue(octokit, repository, number))
  const ended = await endIssueLink({ organizationId, linkId: link.id, reason, isIssueClosed, actor: SYSTEM_ACTOR })
  if (!ended || !isWritable || (reason === 'resolved' && !isIssueClosed)) return

  // コメントは繰り返すと増えるため、同期を終えた後に 1 回だけ試す。失敗しても結果は変わらない
  try {
    await commentOnPrivateGitHubIssue(
      octokit,
      repository,
      number,
      reason === 'resolved' ? RESOLVED_COMMENT : SUBJECT_DELETED_COMMENT,
    )
  } catch (err) {
    console.warn(`[issue-sync] Failed to comment — link: ${link.id}`, describeError(err))
  }
}

/** その Issue だけの失敗なら記録して次へ進む。続けても失敗する見込みのものは投げ直す */
async function withLinkError(organizationId: string, link: CreatedLink, run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (err) {
    if (!(err instanceof GitHubIssuesError) || err.code !== 'REJECTED') throw err
    console.error(`[issue-sync] Rejected — link: ${link.id}`, describeError(err))
    await recordIssueLinkError(organizationId, link.id, err.message)
  }
}
