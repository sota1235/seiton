import { describe, expect, it, vi } from 'vitest'
import { runInOrder, type RunResult } from './run-in-order'

const options = { intervalMs: 0, isStopped: () => false, onProgress: () => {} }

describe('runInOrder', () => {
  it('前の 1 件が終わってから次を始める', async () => {
    let running = 0
    let max = 0
    const run = async (): Promise<RunResult> => {
      max = Math.max(max, ++running)
      await Promise.resolve()
      running -= 1
      return 'done'
    }
    expect(await runInOrder([1, 2, 3], run, options)).toEqual({ done: 3, failed: 0, halted: false })
    expect(max).toBe(1)
  })

  it('1 件が失敗しても残りを続ける', async () => {
    const onProgress = vi.fn()
    const run = vi.fn(async (item: number): Promise<RunResult> => (item === 1 ? 'failed' : 'done'))
    expect(await runInOrder([1, 2, 3], run, { ...options, onProgress })).toEqual({ done: 2, failed: 1, halted: false })
    expect(onProgress.mock.calls).toEqual([[1], [2], [3]])
  })

  it('続けても失敗する見込みなら、残りを始めない', async () => {
    const run = vi.fn(async (item: number): Promise<RunResult> => (item === 2 ? 'halt' : 'done'))
    expect(await runInOrder([1, 2, 3], run, options)).toEqual({ done: 1, failed: 1, halted: true })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('中止されたら、次の 1 件を始めない', async () => {
    let isStopped = false
    const run = vi.fn(async (): Promise<RunResult> => {
      isStopped = true
      return 'done'
    })
    expect(await runInOrder([1, 2], run, { ...options, isStopped: () => isStopped })).toMatchObject({ done: 1 })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('成功するたびに間を空け、最後の後は待たない', async () => {
    vi.useFakeTimers()
    try {
      const run = vi.fn(async (): Promise<RunResult> => 'done')
      const promise = runInOrder([1, 2], run, { ...options, intervalMs: 1000 })
      await vi.advanceTimersByTimeAsync(999)
      expect(run).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(run).toHaveBeenCalledTimes(2)
      await expect(promise).resolves.toMatchObject({ done: 2 })
    } finally {
      vi.useRealTimers()
    }
  })
})
