import type { AddressInfo } from 'node:net'
import type { DrainResult } from '@seiton/queue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  enqueueDailyScans: vi.fn(),
  handleScanJob: vi.fn(),
  notifyDeadlines: vi.fn(),
  notifyLeaks: vi.fn(),
  syncIssues: vi.fn(),
}))

vi.mock('./worker-handlers', () => ({
  enqueueDailyScans: mocks.enqueueDailyScans,
  handleScanJob: mocks.handleScanJob,
}))
vi.mock('./deadline-notification', () => ({ notifyDeadlines: mocks.notifyDeadlines }))
vi.mock('./leak-notification', () => ({ notifyLeaks: mocks.notifyLeaks }))
vi.mock('./issue-sync', () => ({ syncIssues: mocks.syncIssues }))

const { createWorkerServer } = await import('./worker-server')

const MAX_MILLIS = 60_000
const EMPTY: DrainResult = { processed: 0, failed: 0, drained: true }

describe('createWorkerServer', () => {
  const drainScanQueue = vi.fn()
  let server: ReturnType<typeof createWorkerServer>
  let baseUrl: string

  beforeEach(async () => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    drainScanQueue.mockResolvedValue(EMPTY)
    server = createWorkerServer({ enqueueScan: vi.fn(), drainScanQueue }, MAX_MILLIS)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
  })

  const post = async (path: string) => {
    const res = await fetch(`${baseUrl}${path}`, { method: 'POST' })
    return { status: res.status, body: await res.json() }
  }

  /** 最初のドレインを、finish を呼ぶまで終わらせない */
  function holdFirstDrain() {
    let finish!: (result: DrainResult) => void
    drainScanQueue.mockReturnValueOnce(new Promise<DrainResult>((resolve) => (finish = resolve)))
    return (result: DrainResult) => finish(result)
  }

  it('/drain はキューを処理して漏洩を通知し、件数を返す', async () => {
    const leakNotifications = { sent: 1, failed: 0, noSlackAccount: 0 }
    mocks.notifyLeaks.mockResolvedValue(leakNotifications)
    drainScanQueue.mockResolvedValue({ processed: 2, failed: 1, drained: true })

    expect(await post('/drain')).toEqual({
      status: 200,
      body: { status: 'ok', processed: 2, failed: 1, drained: true, reran: false, leakNotifications },
    })
    expect(drainScanQueue).toHaveBeenCalledExactlyOnceWith(mocks.handleScanJob, { maxMillis: expect.any(Number) })
  })

  it('漏洩の通知は、スキャンの処理中でも行うが並走させない', async () => {
    const finish = holdFirstDrain()
    const first = post('/drain')
    await vi.waitFor(() => expect(mocks.notifyLeaks).toHaveBeenCalledTimes(1))

    let finishNotify!: () => void
    mocks.notifyLeaks.mockReturnValueOnce(new Promise<void>((resolve) => (finishNotify = resolve)))
    const second = post('/drain')
    await vi.waitFor(() => expect(mocks.notifyLeaks).toHaveBeenCalledTimes(2))
    expect((await post('/drain')).body).toMatchObject({ leakNotifications: null })
    expect(mocks.notifyLeaks).toHaveBeenCalledTimes(2)

    finishNotify()
    finish(EMPTY)
    await Promise.all([first, second])
  })

  it('スキャンの処理に失敗しても、漏洩の通知が終わるまで応答しない', async () => {
    drainScanQueue.mockRejectedValueOnce(new Error('not started'))
    let finishNotify!: () => void
    mocks.notifyLeaks.mockReturnValueOnce(new Promise<void>((resolve) => (finishNotify = resolve)))
    let responded = false
    const response = post('/drain').then((result) => {
      responded = true
      return result
    })
    await vi.waitFor(() => expect(drainScanQueue).toHaveBeenCalled())
    // 別のリクエストが往復する間に、応答していないことを確かめる
    await fetch(`${baseUrl}/healthz`)
    expect(responded).toBe(false)

    finishNotify()
    expect((await response).status).toBe(500)
  })

  it('漏洩の通知に失敗しても、スキャンの処理は成功として返す', async () => {
    mocks.notifyLeaks.mockRejectedValueOnce(new Error('boom'))
    expect(await post('/drain')).toMatchObject({ status: 200, body: { drained: true, leakNotifications: null } })
  })

  it('処理中に呼ばれても並走させず、終わってからもう一度だけ処理する', async () => {
    const finish = holdFirstDrain()
    drainScanQueue.mockResolvedValueOnce({ processed: 1, failed: 0, drained: true })
    const first = post('/drain')
    await vi.waitFor(() => expect(drainScanQueue).toHaveBeenCalledTimes(1))

    for (let i = 0; i < 2; i++) {
      expect((await post('/drain')).body).toMatchObject({ processed: 0, drained: false })
    }
    expect(drainScanQueue).toHaveBeenCalledTimes(1)

    finish({ processed: 2, failed: 1, drained: true })
    expect((await first).body).toMatchObject({ processed: 3, failed: 1, drained: true, reran: true })
    expect(drainScanQueue).toHaveBeenCalledTimes(2)
  })

  it('もう一度処理するときも、時間の上限を最初から数え直さない', async () => {
    const finish = holdFirstDrain()
    const startedAt = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(startedAt)
    const first = post('/drain')
    await vi.waitFor(() => expect(drainScanQueue).toHaveBeenCalledTimes(1))
    await post('/drain')

    now.mockReturnValue(startedAt + 50_000)
    finish(EMPTY)
    await first

    expect(drainScanQueue.mock.calls.map(([, options]) => options)).toEqual([{ maxMillis: 60_000 }, { maxMillis: 10_000 }])
  })

  it('時間切れで終わったら、処理中に呼ばれていても続けない', async () => {
    const finish = holdFirstDrain()
    const first = post('/drain')
    await vi.waitFor(() => expect(drainScanQueue).toHaveBeenCalledTimes(1))
    await post('/drain')

    finish({ processed: 1, failed: 0, drained: false })

    expect((await first).body).toMatchObject({ drained: false })
    expect(drainScanQueue).toHaveBeenCalledTimes(1)
  })

  it('処理に失敗したら 500 を返し、次の呼び出しでは処理する', async () => {
    drainScanQueue.mockRejectedValueOnce(new Error('not started'))

    expect(await post('/drain')).toEqual({ status: 500, body: { status: 'error' } })
    expect((await post('/drain')).status).toBe(200)
    expect(drainScanQueue).toHaveBeenCalledTimes(2)
  })

  it('/enqueue/daily は、投入が終わってから処理する', async () => {
    const calls: string[] = []
    mocks.enqueueDailyScans.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      calls.push('enqueued')
    })
    drainScanQueue.mockImplementation(async () => {
      calls.push('drained')
      return EMPTY
    })

    expect((await post('/enqueue/daily')).status).toBe(200)
    expect(calls).toEqual(['enqueued', 'drained'])
  })

  it.each([
    ['/notify/daily', mocks.notifyDeadlines],
    ['/sync/issues', mocks.syncIssues],
  ])('%s は、一部が失敗しても 200 で件数を返し、全体が失敗したときだけ 500 を返す', async (path, run) => {
    run.mockResolvedValueOnce({ failed: 1 })
    expect(await post(path)).toEqual({ status: 200, body: { status: 'ok', failed: 1 } })

    run.mockRejectedValueOnce(new Error('boom'))
    expect(await post(path)).toEqual({ status: 500, body: { status: 'error' } })
    expect(drainScanQueue).not.toHaveBeenCalled()
  })

  it('GET では処理を始めない', async () => {
    expect((await fetch(`${baseUrl}/drain`)).status).toBe(404)
    expect((await fetch(`${baseUrl}/healthz`)).status).toBe(200)
    expect(drainScanQueue).not.toHaveBeenCalled()
  })
})
