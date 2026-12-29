import { createId } from '@paralleldrive/cuid2'
import { db, integrations, organizations, scanLogs } from '@seiton/db'
import { eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PgBossScanQueue } from './pg-boss-scan-queue'
import { requestScan } from './request-scan'
import { describeScanQueueContract, scanJob } from './scan-queue-contract'
import { SCAN_JOB_RETRY_LIMIT } from './types'

/** 重複の防止・再試行・トランザクションは PostgreSQL と pg-boss が担うため、実 DB で確かめる */

// 開発中のジョブを処理したり消したりしないよう、テストごとに専用のスキーマを使う
const schemas: string[] = []

function createQueue(): PgBossScanQueue {
  const schema = `pgboss_itest_${createId()}`
  schemas.push(schema)
  return new PgBossScanQueue({ schema })
}

afterAll(async () => {
  await db.transaction(async (tx) => {
    // 一緒に消えるものの一覧が、テストの出力に並ぶのを防ぐ
    await tx.execute(sql`SET LOCAL client_min_messages TO warning`)
    for (const schema of schemas) await tx.execute(sql`DROP SCHEMA IF EXISTS ${sql.identifier(schema)} CASCADE`)
  })
})

describeScanQueueContract('PgBossScanQueue', createQueue)

describe('PgBossScanQueue', () => {
  let queue: PgBossScanQueue

  beforeEach(async () => {
    queue = createQueue()
    await queue.start()
  })

  afterEach(async () => {
    await queue.stop()
  })

  /** 再試行までの待ち時間を過ぎたことにする */
  async function skipRetryDelay() {
    const jobs = sql`${sql.identifier(schemas.at(-1)!)}.job`
    await db.execute(sql`UPDATE ${jobs} SET start_after = now() - interval '1 second' WHERE state = 'retry'`)
  }

  const failing = async () => {
    throw new Error('boom')
  }

  it('失敗したジョブは、待ち時間の後に上限の回数まで再試行する', async () => {
    await queue.enqueueScan(scanJob('int-1', 'log-1'))
    expect((await queue.drainScanQueue(failing)).failed).toBe(1)
    // 待ち時間の間は取り出さない
    expect((await queue.drainScanQueue(failing)).failed).toBe(0)

    let retried = 0
    for (let i = 0; i < SCAN_JOB_RETRY_LIMIT + 1; i++) {
      await skipRetryDelay()
      retried += (await queue.drainScanQueue(failing)).failed
    }
    expect(retried).toBe(SCAN_JOB_RETRY_LIMIT)
  })

  it('再試行待ちのジョブと新しく投入したジョブが重なっても、同じインテグレーションを並走させない', async () => {
    await queue.enqueueScan(scanJob('int-1', 'log-1'))
    await queue.drainScanQueue(failing)
    await queue.enqueueScan(scanJob('int-1', 'log-2'))
    await queue.enqueueScan(scanJob('int-2', 'log-3'))
    await skipRetryDelay()

    const running: string[] = []
    const overlaps: string[][] = []
    const result = await queue.drainScanQueue(async ({ integrationId }) => {
      running.push(integrationId)
      overlaps.push([...running])
      await new Promise((resolve) => setTimeout(resolve, 50))
      running.splice(running.indexOf(integrationId), 1)
      // 先のジョブが失敗しても、後のジョブを処理する
      if (integrationId === 'int-1' && overlaps.length <= 2) throw new Error('boom')
    })

    expect(result).toEqual({ processed: 2, failed: 1, timedOut: 0, drained: true })
    expect(overlaps.filter((ids) => new Set(ids).size !== ids.length)).toEqual([])
    // 別のインテグレーションとは並走する
    expect(overlaps.some((ids) => ids.length === 2)).toBe(true)
  })

  it('時間の上限に達したら、残りのジョブをキューに残して返す', async () => {
    await queue.enqueueScan(scanJob('int-1', 'log-1'))

    expect(await queue.drainScanQueue(async () => {}, { maxMillis: 0 })).toEqual({
      processed: 0, failed: 0, timedOut: 0, drained: false,
    })
    expect(await queue.drainScanQueue(async () => {}, { maxMillis: 60_000 })).toEqual({
      processed: 1, failed: 0, timedOut: 0, drained: true,
    })
  })

  /** 打ち切りが伝わるまで終わらないジョブ */
  const untilAborted = (signal: AbortSignal) =>
    new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))

  const jobStates = async () => {
    const jobs = sql`${sql.identifier(schemas.at(-1)!)}.job`
    const rows = await db.execute<{ scanLogId: string; state: string }>(
      sql`SELECT data->>'scanLogId' AS "scanLogId", state FROM ${jobs} ORDER BY 1`,
    )
    return Object.fromEntries(rows.map(({ scanLogId, state }) => [scanLogId, state]))
  }

  it('時間の上限で打ち切ったジョブは、待ち時間の後に再試行する', async () => {
    await queue.enqueueScan(scanJob('int-1', 'log-1'))

    const first = await queue.drainScanQueue((_data, { signal }) => untilAborted(signal), { jobTimeoutMillis: 50 })
    expect(first).toEqual({ processed: 0, failed: 1, timedOut: 1, drained: false })
    expect(await jobStates()).toEqual({ 'log-1': 'retry' })

    await skipRetryDelay()
    expect(await queue.drainScanQueue(async () => {})).toEqual({ processed: 1, failed: 0, timedOut: 0, drained: true })
  })

  it('先に終わったジョブは、同じバッチのジョブを待たずに完了にする', async () => {
    await queue.enqueueScan(scanJob('int-1', 'log-1'))
    await queue.enqueueScan(scanJob('int-2', 'log-2'))
    let finishFirst!: () => void
    const firstFinished = new Promise<void>((resolve) => (finishFirst = resolve))
    let statesWhileRunning: Record<string, string> | undefined

    await queue.drainScanQueue(async ({ scanLogId }) => {
      if (scanLogId === 'log-1') return finishFirst()
      await firstFinished
      // 完了の記録は、ハンドラが返った後に行われる
      await expect.poll(async () => (statesWhileRunning = await jobStates())['log-1']).toBe('completed')
    })

    expect(statesWhileRunning).toEqual({ 'log-1': 'completed', 'log-2': 'active' })
  })

  it('打ち切った後は、同じバッチで順番を待っていたジョブを始めず、再試行に回す', async () => {
    // 再試行待ちのジョブと新しいジョブを重ね、同じインテグレーションの 2 件を 1 つのバッチに入れる
    await queue.enqueueScan(scanJob('int-1', 'log-1'))
    await queue.drainScanQueue(failing)
    await queue.enqueueScan(scanJob('int-1', 'log-2'))
    await skipRetryDelay()
    const started: string[] = []

    const result = await queue.drainScanQueue(
      ({ scanLogId }, { signal }) => {
        started.push(scanLogId)
        return untilAborted(signal)
      },
      { jobTimeoutMillis: 50 },
    )

    expect(started).toHaveLength(1)
    expect(result).toEqual({ processed: 0, failed: 2, timedOut: 1, drained: false })
    expect(await jobStates()).toEqual({ 'log-1': 'retry', 'log-2': 'retry' })
  })

  it('トランザクションを取り消すと、ジョブも投入されない', async () => {
    await expect(
      db.transaction(async (tx) => {
        await queue.enqueueScan(scanJob('int-1', 'log-1'), { tx })
        throw new Error('rollback')
      }),
    ).rejects.toThrow('rollback')

    expect((await queue.drainScanQueue(async () => {})).processed).toBe(0)
  })

  describe('requestScan', () => {
    let input: { integrationId: string; organizationId: string; trigger: 'manual' }

    beforeEach(async () => {
      const [organizationId, integrationId] = [createId(), createId()]
      await db.insert(organizations).values({ id: organizationId, name: 'itest' })
      await db.insert(integrations).values({
        id: integrationId, organizationId, type: 'github', status: 'active', displayName: 'itest', config: {},
      })
      input = { integrationId, organizationId, trigger: 'manual' }
    })

    const findLogs = () => db.select().from(scanLogs).where(eq(scanLogs.integrationId, input.integrationId))

    it('同時に呼んでも、受け付けるのは 1 件だけ', async () => {
      const results = await Promise.all([1, 2, 3].map(() => requestScan(queue, input)))

      const logs = await findLogs()
      expect(logs).toHaveLength(1)
      expect(results.map(({ status }) => status).sort()).toEqual(['already_active', 'already_active', 'queued'])
      const ran: string[] = []
      await queue.drainScanQueue(async ({ scanLogId }) => void ran.push(scanLogId))
      expect(ran).toEqual([logs[0]?.id])
    })

    it('キュー待ちのジョブと重なったら、処理されない実行履歴を残さない', async () => {
      // 履歴の確認をすり抜けた場合と同じく、キューにだけジョブがある状態にする
      await queue.enqueueScan(scanJob(input.integrationId, 'log-1'))

      expect(await requestScan(queue, input)).toEqual({ status: 'already_active' })
      expect(await findLogs()).toEqual([])
    })
  })
})
