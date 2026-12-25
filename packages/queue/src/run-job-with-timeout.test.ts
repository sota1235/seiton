import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JOB_ABORT_GRACE_MILLIS, ScanJobTimeoutError, runJobWithTimeout } from './run-job-with-timeout'

describe('runJobWithTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('時間内に完了したら fulfilled を返し、タイマーを残さない', async () => {
    const outcome = await runJobWithTimeout(async () => {}, { timeoutMillis: 1000 })

    expect(outcome).toEqual({ status: 'fulfilled' })
    // タイマーが残るとプロセスの終了を妨げる
    expect(vi.getTimerCount()).toBe(0)
  })

  it('時間内に失敗したら、その理由を rejected で返す', async () => {
    const error = new Error('scan failed')

    const outcome = await runJobWithTimeout(
      async () => {
        throw error
      },
      { timeoutMillis: 1000 },
    )

    expect(outcome).toEqual({ status: 'rejected', reason: error })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ハンドラが同期的に throw しても rejected として扱う', async () => {
    const outcome = await runJobWithTimeout(
      () => {
        throw new Error('sync failure')
      },
      { timeoutMillis: 1000 },
    )

    expect(outcome).toMatchObject({ status: 'rejected' })
  })

  it('応答しないハンドラは時間上限で打ち切り、signal を abort して timed_out を返す', async () => {
    let signalSeen: AbortSignal | undefined
    const result = runJobWithTimeout(
      (signal) => {
        signalSeen = signal
        return new Promise<void>(() => {})
      },
      { timeoutMillis: 1000, abortGraceMillis: 50 },
    )

    await vi.advanceTimersByTimeAsync(999)
    expect(signalSeen?.aborted).toBe(false)

    // 上限に達すると abort し、後始末の猶予だけ待ってから戻る
    await vi.advanceTimersByTimeAsync(1)
    expect(signalSeen?.aborted).toBe(true)
    expect(signalSeen?.reason).toBeInstanceOf(ScanJobTimeoutError)

    await vi.advanceTimersByTimeAsync(50)
    const outcome = await result

    expect(outcome.status).toBe('timed_out')
    expect(outcome).toMatchObject({ reason: expect.any(ScanJobTimeoutError) })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('abort に応じて終了するハンドラなら、猶予を使い切らずに timed_out を返す', async () => {
    const cleanedUp = vi.fn()
    const result = runJobWithTimeout(
      (signal) =>
        new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => {
            cleanedUp()
            reject(signal.reason)
          })
        }),
      { timeoutMillis: 1000 },
    )

    await vi.advanceTimersByTimeAsync(1000)
    const outcome = await result

    expect(cleanedUp).toHaveBeenCalledTimes(1)
    expect(outcome.status).toBe('timed_out')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('猶予を省略した場合は既定の猶予だけ待つ', async () => {
    const settled = vi.fn()
    void runJobWithTimeout(() => new Promise<void>(() => {}), { timeoutMillis: 1000 }).then(settled)

    await vi.advanceTimersByTimeAsync(1000 + JOB_ABORT_GRACE_MILLIS - 1)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ status: 'timed_out' }))
  })

  it('打ち切った後にハンドラが失敗しても unhandled rejection にならない', async () => {
    let rejectLater: (err: Error) => void = () => {}
    const result = runJobWithTimeout(
      () =>
        new Promise<void>((_, reject) => {
          rejectLater = reject
        }),
      { timeoutMillis: 1000, abortGraceMillis: 10 },
    )

    await vi.advanceTimersByTimeAsync(1010)
    await expect(result).resolves.toMatchObject({ status: 'timed_out' })

    const unhandled = vi.fn()
    process.once('unhandledRejection', unhandled)
    rejectLater(new Error('late failure'))
    await vi.advanceTimersByTimeAsync(0)
    process.removeListener('unhandledRejection', unhandled)

    expect(unhandled).not.toHaveBeenCalled()
  })
})

describe('ScanJobTimeoutError', () => {
  it('スキャン履歴にそのまま表示できる文言で制限時間を伝える', () => {
    expect(new ScanJobTimeoutError(25 * 60 * 1000).message).toBe(
      '制限時間（25 分）を超えたため打ち切りました',
    )
    expect(new ScanJobTimeoutError(90 * 1000).message).toBe('制限時間（90 秒）を超えたため打ち切りました')
  })
})
