import { describe, it, expect, vi } from 'vitest'
import { mapWithConcurrency } from './concurrency'

/** 解決を外部から制御できる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('mapWithConcurrency', () => {
  it('入力順を保った結果を返す', async () => {
    const result = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (n) => n * 2)
    expect(result).toEqual([2, 4, 6, 8, 10])
  })

  it('空配列では処理を呼ばない', async () => {
    const fn = vi.fn()
    await expect(mapWithConcurrency([], 3, fn)).resolves.toEqual([])
    expect(fn).not.toHaveBeenCalled()
  })

  it('同時実行数が上限を超えない', async () => {
    let inFlight = 0
    let maxInFlight = 0

    const result = await mapWithConcurrency(Array.from({ length: 20 }, (_, i) => i), 3, async (n) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await Promise.resolve()
      inFlight -= 1
      return n
    })

    expect(maxInFlight).toBeLessThanOrEqual(3)
    expect(result).toHaveLength(20)
  })

  it('上限に達している間は次の処理を開始しない', async () => {
    const first = deferred<string>()
    const started: number[] = []

    const promise = mapWithConcurrency([0, 1], 1, async (n) => {
      started.push(n)
      if (n === 0) return first.promise
      return 'second'
    })

    // 1 件目が解決するまで 2 件目は始まらない
    await Promise.resolve()
    expect(started).toEqual([0])

    first.resolve('first')
    await expect(promise).resolves.toEqual(['first', 'second'])
    expect(started).toEqual([0, 1])
  })

  it('要素数より大きい上限を渡しても動作する', async () => {
    await expect(mapWithConcurrency([1, 2], 10, async (n) => n)).resolves.toEqual([1, 2])
  })

  it('上限が 1 未満の場合はエラーにする', async () => {
    await expect(mapWithConcurrency([1], 0, async (n) => n)).rejects.toThrow('limit >= 1')
  })
})
