import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-auth'
import { TASK_TAB_VALUES } from '@/lib/task-types'
import {
  getUnlinkedTasks,
  getRotationDueTasks,
  getNoteUnattachedTasks,
  getRevokePendingTasks,
  getIssuerDeadTasks,
  getIssuerMissingTasks,
  getLinksAllDeadTasks,
  getDeadKeyDeployedTasks,
  getIntegrationDisconnectedTasks,
  getArchivedButPresentTasks,
  countUnlinkedTasks,
  countRotationDueTasks,
  countNoteUnattachedTasks,
  countRevokePendingTasks,
  countIssuerDeadTasks,
  countIssuerMissingTasks,
  countLinksAllDeadTasks,
  countDeadKeyDeployedTasks,
  countIntegrationDisconnectedTasks,
  countArchivedButPresentTasks,
  type TaskItem,
} from './task-queries'

// 選択されたタイプは行を取得し、それ以外は counts 用に件数だけを取得する
async function loadTaskType<T extends TaskItem>(
  includeRows: boolean,
  fetchRows: () => Promise<T[]>,
  fetchCount: () => Promise<number>,
): Promise<{ rows: T[]; count: number }> {
  if (includeRows) {
    const rows = await fetchRows()
    return { rows, count: rows.length }
  }
  return { rows: [], count: await fetchCount() }
}

const querySchema = z.object({
  type: z.enum(TASK_TAB_VALUES).default('all'),
  myTask: z.enum(['true', 'false']).optional(),
})

export const GET = withAuth(async (req: NextRequest, _ctx, { organizationId, userId }) => {
  const url = new URL(req.url)
  const parsed = querySchema.safeParse({
    type: url.searchParams.get('type') ?? undefined,
    myTask: url.searchParams.get('myTask') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { type, myTask } = parsed.data
  const filterUserId = myTask === 'true' ? userId : undefined

  const [unlinked, rotationDue, noteUnattached, revokePending, issuerDead, issuerMissing, linksAllDead, deadKeyDeployed, integrationDisconnected, archivedButPresent] = await Promise.all([
    loadTaskType(
      type === 'all' || type === 'unlinked',
      () => getUnlinkedTasks(organizationId, filterUserId),
      () => countUnlinkedTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'rotation_due',
      () => getRotationDueTasks(organizationId, filterUserId),
      () => countRotationDueTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'note_unattached',
      () => getNoteUnattachedTasks(organizationId, filterUserId),
      () => countNoteUnattachedTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'revoke_pending',
      () => getRevokePendingTasks(organizationId, filterUserId),
      () => countRevokePendingTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'issuer_dead',
      () => getIssuerDeadTasks(organizationId, filterUserId),
      () => countIssuerDeadTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'issuer_missing',
      () => getIssuerMissingTasks(organizationId, filterUserId),
      () => countIssuerMissingTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'links_all_dead',
      () => getLinksAllDeadTasks(organizationId, filterUserId),
      () => countLinksAllDeadTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'dead_key_deployed',
      () => getDeadKeyDeployedTasks(organizationId, filterUserId),
      () => countDeadKeyDeployedTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'integration_disconnected',
      () => getIntegrationDisconnectedTasks(organizationId, filterUserId),
      () => countIntegrationDisconnectedTasks(organizationId, filterUserId),
    ),
    loadTaskType(
      type === 'all' || type === 'archived_but_present',
      () => getArchivedButPresentTasks(organizationId, filterUserId),
      () => countArchivedButPresentTasks(organizationId, filterUserId),
    ),
  ])

  // 非選択タイプの rows は空配列のため、単純結合で選択タイプの行だけが残る
  const tasks: TaskItem[] = [
    ...unlinked.rows,
    ...rotationDue.rows,
    ...noteUnattached.rows,
    ...revokePending.rows,
    ...issuerDead.rows,
    ...issuerMissing.rows,
    ...linksAllDead.rows,
    ...deadKeyDeployed.rows,
    ...integrationDisconnected.rows,
    ...archivedButPresent.rows,
  ]

  return NextResponse.json({
    tasks,
    counts: {
      all:
        unlinked.count +
        rotationDue.count +
        noteUnattached.count +
        revokePending.count +
        issuerDead.count +
        issuerMissing.count +
        linksAllDead.count +
        deadKeyDeployed.count +
        integrationDisconnected.count +
        archivedButPresent.count,
      unlinked: unlinked.count,
      rotation_due: rotationDue.count,
      note_unattached: noteUnattached.count,
      revoke_pending: revokePending.count,
      issuer_dead: issuerDead.count,
      issuer_missing: issuerMissing.count,
      links_all_dead: linksAllDead.count,
      dead_key_deployed: deadKeyDeployed.count,
      integration_disconnected: integrationDisconnected.count,
      archived_but_present: archivedButPresent.count,
    },
  })
})
