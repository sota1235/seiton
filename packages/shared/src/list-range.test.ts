import { describe, expect, it } from 'vitest'
import { rangeAfter } from './list-range'

describe('rangeAfter', () => {
  it.each([
    ['範囲より前で終わる一覧は、件数だけ読み飛ばした扱いにする', { limit: 10, offset: 30 }, 20, { limit: 10, offset: 10 }],
    ['範囲の手前でちょうど終わる一覧からは、何も取らない', { limit: 10, offset: 20 }, 20, { limit: 10, offset: 0 }],
    ['範囲の途中で終わる一覧の後は、残りを先頭から取る', { limit: 10, offset: 15 }, 20, { limit: 5, offset: 0 }],
    ['範囲がすべて収まる一覧の後は、取らない', { limit: 10, offset: 5 }, 20, { limit: 0, offset: 0 }],
    ['0 件の一覧では変わらない', { limit: 10, offset: 5 }, 0, { limit: 10, offset: 5 }],
  ])('%s', (_label, range, count, expected) => {
    expect(rangeAfter(range, count)).toEqual(expected)
  })
})
