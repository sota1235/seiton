import { describe, it, expect, vi } from 'vitest'
import type { DrainResult } from '@seiton/queue'
import { createDrainRunner } from './drain-runner'

const handler = vi.fn(async () => {})

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (err: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const EMPTY: DrainResult = { processed: 0, failed: 0, timedOut: 0, drained: true }

describe('createDrainRunner', () => {
  it('キューの結果をそのまま返し、上限時間とハンドラをキューへ渡す', async () => {
    const drainScanQueue = vi
      .fn()
      .mockResolvedValue({ processed: 2, failed: 1, timedOut: 0, drained: true })
    const drain = createDrainRunner({ drainScanQueue }, handler, { maxMillis: 120_000 })

    await expect(drain()).resolves.toEqual({
      processed: 2,
      failed: 1,
      timedOut: 0,
      drained: true,
      reran: false,
    })
    expect(drainScanQueue).toHaveBeenCalledWith(handler, { maxMillis: 120_000 })
  })

  it('ドレイン中に届いたトリガーは多重起動せず、完了後にもう一度だけ流し直す', async () => {
    const first = deferred<DrainResult>()
    const drainScanQueue = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ processed: 1, failed: 0, timedOut: 0, drained: true })
    const drain = createDrainRunner({ drainScanQueue }, handler, { maxMillis: 1000 })

    const running = drain()
    // 実行中の 2 回目・3 回目は何も処理せずに返る
    await expect(drain()).resolves.toMatchObject({ processed: 0, drained: false, reran: false })
    await expect(drain()).resolves.toMatchObject({ processed: 0, drained: false, reran: false })
    expect(drainScanQueue).toHaveBeenCalledTimes(1)

    first.resolve({ processed: 3, failed: 0, timedOut: 0, drained: true })

    await expect(running).resolves.toEqual({
      processed: 4,
      failed: 0,
      timedOut: 0,
      drained: true,
      reran: true,
    })
    expect(drainScanQueue).toHaveBeenCalledTimes(2)
  })

  it('時間切れで打ち切られたドレインは、トリガーが届いていても流し直さない', async () => {
    const first = deferred<DrainResult>()
    const drainScanQueue = vi.fn().mockReturnValueOnce(first.promise)
    const drain = createDrainRunner({ drainScanQueue }, handler, { maxMillis: 1000 })

    const running = drain()
    await drain()
    first.resolve({ processed: 1, failed: 0, timedOut: 0, drained: false })

    await expect(running).resolves.toMatchObject({ processed: 1, drained: false, reran: true })
    expect(drainScanQueue).toHaveBeenCalledTimes(1)
  })

  it('キューが失敗しても多重起動ガードを解除し、次のトリガーで再開できる', async () => {
    const drainScanQueue = vi
      .fn()
      .mockRejectedValueOnce(new Error('database is down'))
      .mockResolvedValueOnce(EMPTY)
    const drain = createDrainRunner({ drainScanQueue }, handler, { maxMillis: 1000 })

    await expect(drain()).rejects.toThrow('database is down')
    await expect(drain()).resolves.toMatchObject({ drained: true })
    expect(drainScanQueue).toHaveBeenCalledTimes(2)
  })

  it('ジョブを時間上限で打ち切った件数を返し、以後は再起動されるまでドレインを始めない', async () => {
    const drainScanQueue = vi
      .fn()
      .mockResolvedValueOnce({ processed: 1, failed: 1, timedOut: 1, drained: false })
    const drain = createDrainRunner({ drainScanQueue }, handler, { maxMillis: 1000 })

    await expect(drain()).resolves.toEqual({
      processed: 1,
      failed: 1,
      timedOut: 1,
      drained: false,
      reran: false,
    })

    // 打ち切ったスキャンの処理が残っている可能性があるため、同じプロセスでは再開しない
    await expect(drain()).resolves.toEqual({
      processed: 0,
      failed: 0,
      timedOut: 0,
      drained: false,
      reran: false,
    })
    expect(drainScanQueue).toHaveBeenCalledTimes(1)
  })
})
