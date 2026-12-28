import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { hasPermission } from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'
import { canSendInputRequests } from '@/lib/input-request'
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
  get: (organizationId: string, userId?: string) => Promise<TaskItem[]>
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

type LoadedTaskType = { taskType: TaskType; rows: TaskItem[]; count: number }

// 選択されたタイプは行を取得し、それ以外は counts 用に件数だけを取得する
async function loadTaskType(
  taskType: Exclude<TaskType, 'leaked'>,
  includeRows: boolean,
  organizationId: string,
  userId?: string,
): Promise<LoadedTaskType> {
  const { get, count } = TASK_LOADERS[taskType]
  if (includeRows) {
    const rows = await get(organizationId, userId)
    return { taskType, rows, count: rows.length }
  }
  return { taskType, rows: [], count: await count(organizationId, userId) }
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
  const { type, myTask, includeDismissed } = parsed.data
  const filterUserId = myTask === 'true' ? userId : undefined

  const [leaks, others, issueIntegration, issueLinks, inputRequests] = await Promise.all([
    getLeakedTasks(organizationId, filterUserId),
    Promise.all(
      TASK_TYPES.filter((taskType) => taskType !== 'leaked').map((taskType) =>
        loadTaskType(taskType, type === 'all' || type === taskType, organizationId, filterUserId),
      ),
    ),
    findIssueIntegration(organizationId),
    listOpenIssueLinks(organizationId),
    listInputRequests(organizationId),
  ])

  const leakRows = type === 'leaked' && includeDismissed === 'true' ? [...leaks.open, ...leaks.dismissed] : leaks.open
  const results: LoadedTaskType[] = [
    { taskType: 'leaked', rows: type === 'all' || type === 'leaked' ? leakRows : [], count: leaks.open.length },
    ...others,
  ]

  // 非選択タイプの rows は空配列のため、単純結合で選択タイプの行だけが残る
  const tasks: TaskItem[] = results.flatMap((result) => result.rows)

  return NextResponse.json({
    tasks,
    issueLinks,
    inputRequests,
    // 未紐付けの Location の情報の入力を、Slack で依頼できるか
    canRequestInput: canSendInputRequests() && hasPermission(role, 'inventory', 'update'),
    // 対応不要にした漏洩があるか（一覧に出す切り替えを見せるかどうかに使う）
    hasDismissedLeaks: leaks.dismissed.length > 0,
    // Issue の作成と、紐付けの解除ができるか
    canManageIssues: issueIntegration !== undefined && hasPermission(role, 'inventory', 'update'),
    counts: {
      all: results.reduce((sum, result) => sum + result.count, 0),
      ...Object.fromEntries(results.map((result) => [result.taskType, result.count])),
    },
  })
})
