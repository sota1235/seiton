import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  cleanupOldScanLogs,
  db,
  findActiveScanLog,
  integrations,
  listScanLogs,
  organizations,
  recoverStaleRunningScanLogs,
  scanLogEntries,
  scanLogs,
} from '../index'

/** どの実行履歴を中断にし、消し、実行中とみなすかは where 句だけで決まるため、実 DB で確かめる */

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

async function createIntegration(organizationId: string): Promise<string> {
  const id = createId()
  await db.insert(integrations).values({ id, organizationId, type: 'github', status: 'active', displayName: 'itest', config: {} })
  return id
}

describe('実行履歴の対象の選び方（実 DB）', () => {
  const now = new Date()
  let organizationId: string
  let integrationId: string

  beforeEach(async () => {
    organizationId = createId()
    await db.insert(organizations).values({ id: organizationId, name: 'itest' })
    integrationId = await createIntegration(organizationId)
  })

  async function addLog(status: string, age: number, target = integrationId): Promise<string> {
    const id = createId()
    const at = new Date(now.getTime() - age)
    await db.insert(scanLogs).values({ id, organizationId, integrationId: target, status, startedAt: at, createdAt: at })
    return id
  }

  const logs = () => db.query.scanLogs.findMany({ where: eq(scanLogs.organizationId, organizationId) })
  const idsOf = (rows: { id: string }[]) => rows.map(({ id }) => id).sort()

  it('1 時間を超えた実行中の履歴だけを中断にする', async () => {
    const stale = await addLog('running', 61 * MINUTE)
    await addLog('running', 59 * MINUTE)
    await addLog('queued', 2 * DAY)
    await addLog('success', 2 * DAY)
    await addLog('running', 2 * DAY, await createIntegration(organizationId))

    expect(await recoverStaleRunningScanLogs({ organizationId, integrationId, now })).toBe(1)
    expect(idsOf((await logs()).filter(({ status }) => status === 'interrupted'))).toEqual([stale])
  })

  it('90 日を超えた履歴だけを、明細ごと消す', async () => {
    const old = await addLog('success', 90 * DAY + MINUTE)
    const kept = [
      await addLog('success', 90 * DAY - MINUTE),
      await addLog('failed', 0),
      await addLog('success', 91 * DAY, await createIntegration(organizationId)),
    ]
    await db.insert(scanLogEntries).values({
      id: createId(), organizationId, scanLogId: old, sequence: 0, level: 'info', message: 'itest',
    })

    expect(await cleanupOldScanLogs({ organizationId, integrationId, now })).toBe(1)
    expect(idsOf(await logs())).toEqual(kept.sort())
    expect(await db.select().from(scanLogEntries).where(eq(scanLogEntries.organizationId, organizationId))).toEqual([])
  })

  it('ほかの組織を指定しても、履歴に触れない', async () => {
    const other = createId()
    await addLog('running', 100 * DAY)

    expect(await recoverStaleRunningScanLogs({ organizationId: other, integrationId, now })).toBe(0)
    expect(await cleanupOldScanLogs({ organizationId: other, integrationId, now })).toBe(0)
  })

  it('カーソルで続きを取り、同じ時刻の履歴も抜けや重複なく新しい順に返す', async () => {
    const newest = await addLog('success', 0)
    const sameTime = [await addLog('success', MINUTE), await addLog('success', MINUTE), await addLog('success', MINUTE)]
    const oldest = await addLog('success', 2 * MINUTE)
    await addLog('success', MINUTE, await createIntegration(organizationId))

    const ids: string[] = []
    let cursor: Awaited<ReturnType<typeof listScanLogs>>['nextCursor'] = null
    do {
      const page = await listScanLogs({ organizationId, integrationId, limit: 2, cursor })
      ids.push(...page.items.map(({ id }) => id))
      cursor = page.nextCursor
    } while (cursor && ids.length < 10)

    expect(ids).toEqual([newest, ...sameTime.sort().reverse(), oldest])
  })

  it.each(['queued', 'running'])('期間内の %s だけを、進行中とみなす', async (status) => {
    await addLog('success', 0)
    await addLog(status, 101 * MINUTE)
    await addLog(status, 0, await createIntegration(organizationId))
    expect(await findActiveScanLog(integrationId, organizationId, 100)).toBeUndefined()

    const active = await addLog(status, 99 * MINUTE)
    expect((await findActiveScanLog(integrationId, organizationId, 100))?.id).toBe(active)
    expect(await findActiveScanLog(integrationId, createId(), 100)).toBeUndefined()
  })
})
