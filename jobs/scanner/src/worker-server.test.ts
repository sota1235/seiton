import type { AddressInfo, Socket } from 'node:net'
import type { DrainResult } from '@seiton/queue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  enqueueDailyScans: vi.fn(),
  handleScanJob: vi.fn(),
  notifyDeadlines: vi.fn(),
  syncIssues: vi.fn(),
}))

vi.mock('./worker-handlers', () => ({
  enqueueDailyScans: mocks.enqueueDailyScans,
  handleScanJob: mocks.handleScanJob,
}))
vi.mock('./deadline-notification', () => ({ notifyDeadlines: mocks.notifyDeadlines }))
vi.mock('./issue-sync', () => ({ syncIssues: mocks.syncIssues }))

const { createWorkerServer, stopBeforeRestart } = await import('./worker-server')

const MAX_MILLIS = 60_000
const EMPTY: DrainResult = { processed: 0, failed: 0, timedOut: 0, drained: true }
/** ジョブを時間の上限で打ち切ったドレインの結果 */
const TIMED_OUT: DrainResult = { processed: 1, failed: 1, timedOut: 1, drained: false }

describe('createWorkerServer', () => {
  const drainScanQueue = vi.fn()
  const onJobTimedOut = vi.fn()
  let server: ReturnType<typeof createWorkerServer>
  let baseUrl: string

  beforeEach(async () => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    drainScanQueue.mockResolvedValue(EMPTY)
    server = createWorkerServer({ enqueueScan: vi.fn(), drainScanQueue }, MAX_MILLIS, onJobTimedOut)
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

  it('/drain はキューを処理し、件数を返す', async () => {
    drainScanQueue.mockResolvedValue({ processed: 2, failed: 1, timedOut: 0, drained: true })

    expect(await post('/drain')).toEqual({
      status: 200,
      body: { status: 'ok', processed: 2, failed: 1, timedOut: 0, drained: true, reran: false },
    })
    expect(drainScanQueue).toHaveBeenCalledExactlyOnceWith(mocks.handleScanJob, { maxMillis: expect.any(Number) })
    expect(onJobTimedOut).not.toHaveBeenCalled()
  })

  it.each(['/drain', '/enqueue/daily'])(
    '%s でジョブを時間の上限で打ち切ったら、件数を返して接続を閉じ、再起動を求める',
    async (path) => {
      mocks.enqueueDailyScans.mockResolvedValue(undefined)
      drainScanQueue.mockResolvedValue(TIMED_OUT)

      const res = await fetch(`${baseUrl}${path}`, { method: 'POST' })

      expect(await res.json()).toMatchObject({ status: 'ok', processed: 1, failed: 1, timedOut: 1, drained: false })
      expect(res.headers.get('connection')).toBe('close')
      expect(onJobTimedOut).toHaveBeenCalledTimes(1)
    },
  )

  it('呼び出し元が先に接続を切っていても、打ち切ったら再起動を求める', async () => {
    // 時間の上限に達する頃には、呼び出し元のタイムアウトで接続が切れていることが多い
    let finish!: (result: DrainResult) => void
    drainScanQueue.mockReturnValue(new Promise<DrainResult>((resolve) => (finish = resolve)))
    const connections: Socket[] = []
    server.on('connection', (socket) => connections.push(socket))
    const caller = new AbortController()
    const request = fetch(`${baseUrl}/drain`, { method: 'POST', signal: caller.signal }).catch(() => 'aborted')
    await vi.waitFor(() => expect(drainScanQueue).toHaveBeenCalled())
    caller.abort()
    expect(await request).toBe('aborted')
    // サーバー側でも、リクエストを受けた接続が切れたことに気づくまで待つ
    await vi.waitFor(() => expect(connections[0]?.destroyed).toBe(true))

    finish(TIMED_OUT)

    await vi.waitFor(() => expect(onJobTimedOut).toHaveBeenCalledTimes(1))
  })

  it('打ち切った後は、呼ばれても新しい処理を始めない', async () => {
    drainScanQueue.mockResolvedValueOnce(TIMED_OUT)
    await post('/drain')

    expect(await post('/drain')).toEqual({
      status: 200,
      body: { status: 'ok', processed: 0, failed: 0, timedOut: 0, drained: false, reran: false },
    })
    expect(drainScanQueue).toHaveBeenCalledTimes(1)
    // 再起動を求めるのは、打ち切ったドレインの 1 回だけ
    expect(onJobTimedOut).toHaveBeenCalledTimes(1)
  })

  it('処理中に呼ばれても並走させず、終わってからもう一度だけ処理する', async () => {
    const finish = holdFirstDrain()
    drainScanQueue.mockResolvedValueOnce({ processed: 1, failed: 0, timedOut: 0, drained: true })
    const first = post('/drain')
    await vi.waitFor(() => expect(drainScanQueue).toHaveBeenCalledTimes(1))

    for (let i = 0; i < 2; i++) {
      expect((await post('/drain')).body).toMatchObject({ processed: 0, drained: false })
    }
    expect(drainScanQueue).toHaveBeenCalledTimes(1)

    finish({ processed: 2, failed: 1, timedOut: 0, drained: true })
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

    finish({ processed: 1, failed: 0, timedOut: 0, drained: false })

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

describe('stopBeforeRestart', () => {
  const WAIT_MILLIS = 5_000
  let server: ReturnType<typeof createWorkerServer>
  let baseUrl: string
  let finishNotify: () => void

  beforeEach(async () => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // 期限の通知が処理中のまま、再起動が必要になった状況
    mocks.notifyDeadlines.mockReturnValue(new Promise((resolve) => (finishNotify = () => resolve({ sent: 1 }))))
    server = createWorkerServer({ enqueueScan: vi.fn(), drainScanQueue: vi.fn() }, MAX_MILLIS, vi.fn())
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(() => {
    vi.restoreAllMocks()
    server.closeAllConnections()
  })

  const notifyStarted = () => vi.waitFor(() => expect(mocks.notifyDeadlines).toHaveBeenCalled())

  it('処理中の呼び出しが終わるのを待ってからキューを止め、その間の新しい呼び出しは受け付けない', async () => {
    const stop = vi.fn().mockResolvedValue(undefined)
    const notify = fetch(`${baseUrl}/notify/daily`, { method: 'POST' })
    await notifyStarted()

    const stopped = stopBeforeRestart(server, { stop }, WAIT_MILLIS)

    await expect(fetch(`${baseUrl}/healthz`)).rejects.toThrow()
    expect(stop).not.toHaveBeenCalled()

    finishNotify()
    expect((await notify).status).toBe(200)
    await stopped
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('呼び出しが終わらなくても、上限の時間で待つのをやめる', async () => {
    const stop = vi.fn().mockResolvedValue(undefined)
    void fetch(`${baseUrl}/notify/daily`, { method: 'POST' }).catch(() => {})
    await notifyStarted()

    await stopBeforeRestart(server, { stop }, 20)

    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('キューを止められなくても、終了へ進めるよう失敗にしない', async () => {
    const stop = vi.fn().mockRejectedValue(new Error('database is unreachable'))

    await expect(stopBeforeRestart(server, { stop }, WAIT_MILLIS)).resolves.toBeUndefined()
  })
})
