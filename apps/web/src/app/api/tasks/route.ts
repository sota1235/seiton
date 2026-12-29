import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { hasPermission, rangeAfter, type ListRange } from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'
import { canSendInputRequests } from '@/lib/input-request'
import { paginationOf, parsePageQuery } from '@/lib/pagination'
import { TASK_TAB_VALUES, TASK_TYPES, type TaskType } from '@/lib/task-types'
import {
  getUnlinkedTasks,
  getExpiredTasks,
  getRotationDueTasks,
  getExpiringSoonTasks,
  getNoteUnattachedTasks,
  getRevokePendingTasks,
  getIssuerDeadTasks,
  getIssuerMissingTasks,
  getLinksAllDeadTasks,
  getDeadKeyDeployedTasks,
  getIntegrationDisconnectedTasks,
  getArchivedButPresentTasks,
  countUnlinkedTasks,
  countExpiredTasks,
  countRotationDueTasks,
  countExpiringSoonTasks,
  countNoteUnattachedTasks,
  countRevokePendingTasks,
  countIssuerDeadTasks,
  countIssuerMissingTasks,
  countLinksAllDeadTasks,
  countDeadKeyDeployedTasks,
  countIntegrationDisconnectedTasks,
  countArchivedButPresentTasks,
  getLeakedTasks,
  findIssueIntegration,
  listInputRequests,
  listOpenIssueLinks,
  type TaskItem,
} from '@seiton/db'

type TaskLoader = {
  get: (organizationId: string, userId?: string, range?: ListRange) => Promise<TaskItem[]>
  count: (organizationId: string, userId?: string) => Promise<number>
}

// 漏洩以外の種別ごとの行取得・件数取得。TASK_TYPES に種別を追加したときの登録漏れは
// satisfies でコンパイルエラーになる。tasks の並び順・counts のキー順は TASK_TYPES の順に従う
const TASK_LOADERS = {
  unlinked: { get: getUnlinkedTasks, count: countUnlinkedTasks },
  expired: { get: getExpiredTasks, count: countExpiredTasks },
  expiring_soon: { get: getExpiringSoonTasks, count: countExpiringSoonTasks },
  rotation_due: { get: getRotationDueTasks, count: countRotationDueTasks },
  note_unattached: { get: getNoteUnattachedTasks, count: countNoteUnattachedTasks },
  revoke_pending: { get: getRevokePendingTasks, count: countRevokePendingTasks },
  issuer_dead: { get: getIssuerDeadTasks, count: countIssuerDeadTasks },
  issuer_missing: { get: getIssuerMissingTasks, count: countIssuerMissingTasks },
  links_all_dead: { get: getLinksAllDeadTasks, count: countLinksAllDeadTasks },
  dead_key_deployed: { get: getDeadKeyDeployedTasks, count: countDeadKeyDeployedTasks },
  integration_disconnected: { get: getIntegrationDisconnectedTasks, count: countIntegrationDisconnectedTasks },
  archived_but_present: { get: getArchivedButPresentTasks, count: countArchivedButPresentTasks },
} satisfies Record<Exclude<TaskType, 'leaked'>, TaskLoader>

const OTHER_TASK_TYPES = TASK_TYPES.filter((taskType) => taskType !== 'leaked')

type TaskSource = { count: number; load: (range: ListRange) => Promise<TaskItem[]> }

/** 種別ごとの一覧を順につなげ、range の行だけを取得する。範囲に入らない種別には問い合わせない */
async function loadTasksInRange(sources: TaskSource[], range: ListRange): Promise<TaskItem[]> {
  const loading: Promise<TaskItem[]>[] = []
  let rest = range
  for (const { count, load } of sources) {
    if (rest.limit > 0 && rest.offset < count) loading.push(load(rest))
    rest = rangeAfter(rest, count)
  }
  return (await Promise.all(loading)).flat()
}

const querySchema = z.object({
  type: z.enum(TASK_TAB_VALUES).default('all'),
  myTask: z.enum(['true', 'false']).optional(),
  // 漏洩のうち、対応不要にしたものも返す。type=leaked のときだけ効く
  includeDismissed: z.enum(['true', 'false']).optional(),
})

export const GET = withAuth(async (req: NextRequest, _ctx, { organizationId, userId, role }) => {
  const url = new URL(req.url)
  const parsed = querySchema.safeParse({
    type: url.searchParams.get('type') ?? undefined,
    myTask: url.searchParams.get('myTask') ?? undefined,
    includeDismissed: url.searchParams.get('includeDismissed') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const pageQuery = parsePageQuery(req)
  if (pageQuery instanceof NextResponse) return pageQuery
  const { type, myTask, includeDismissed } = parsed.data
  const filterUserId = myTask === 'true' ? userId : undefined

  const [leaks, otherCounts, issueIntegration, issueLinks, inputRequests] = await Promise.all([
    getLeakedTasks(organizationId, filterUserId),
    Promise.all(
      OTHER_TASK_TYPES.map(async (taskType) => ({
        taskType,
        count: await TASK_LOADERS[taskType].count(organizationId, filterUserId),
      })),
    ),
    findIssueIntegration(organizationId),
    listOpenIssueLinks(organizationId),
    listInputRequests(organizationId),
  ])

  // 漏洩は件数を求めるために全件を突き合わせるので、取得済みの行から切り出す
  const leakRows = type === 'leaked' && includeDismissed === 'true' ? [...leaks.open, ...leaks.dismissed] : leaks.open
  const sources: (TaskSource & { taskType: TaskType })[] = [
    {
      taskType: 'leaked',
      count: leakRows.length,
      load: async ({ limit, offset }) => leakRows.slice(offset, offset + limit),
    },
    ...otherCounts.map(({ taskType, count }) => ({
      taskType,
      count,
      load: (range: ListRange) => TASK_LOADERS[taskType].get(organizationId, filterUserId, range),
    })),
  ]
  const selected = sources.filter(({ taskType }) => type === 'all' || type === taskType)
  const totalCount = selected.reduce((sum, { count }) => sum + count, 0)
  // ページを指定できない公開済みの CLI（0.1.0）が残りを取れなくならないよう、指定がなければ全件を返す
  const isPaged = url.searchParams.has('page') || url.searchParams.has('limit')
  const { page, limit } = isPaged ? pageQuery : { page: 1, limit: Math.max(1, totalCount) }
  const tasks = await loadTasksInRange(selected, { limit, offset: (page - 1) * limit })
  const counts = [{ taskType: 'leaked', count: leaks.open.length }, ...otherCounts]

  return NextResponse.json({
    tasks,
    // 対応不要にした漏洩も返すときは counts と一致しないため、ページ数はこちらから求める
    pagination: paginationOf({ page, limit }, totalCount),
    issueLinks,
    inputRequests,
    // 未紐付けの Location の情報の入力を、Slack で依頼できるか
    canRequestInput: canSendInputRequests() && hasPermission(role, 'inventory', 'update'),
    // 対応不要にした漏洩があるか（一覧に出す切り替えを見せるかどうかに使う）
    hasDismissedLeaks: leaks.dismissed.length > 0,
    // Issue の作成と、紐付けの解除ができるか
    canManageIssues: issueIntegration !== undefined && hasPermission(role, 'inventory', 'update'),
    counts: {
      all: counts.reduce((sum, { count }) => sum + count, 0),
      ...Object.fromEntries(counts.map(({ taskType, count }) => [taskType, count])),
    },
  })
})
