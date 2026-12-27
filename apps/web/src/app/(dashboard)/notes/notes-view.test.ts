import { describe, expect, it } from 'vitest'
import { parseNotesView, toNotesQuery } from './notes-view'

const parse = (query: string) => parseNotesView(new URLSearchParams(query))

describe('notes-view', () => {
  it('クエリがなければ初期表示になり、クエリも空になる', () => {
    expect(parse('')).toEqual({ search: '', status: '', category: '', page: 1 })
    expect(toNotesQuery(parse(''))).toBe('')
  })

  it('クエリにした表示状態を、同じ状態に復元できる', () => {
    const view = { search: '決済 & 監査', status: 'archived', category: 'system', page: 3 }
    expect(parse(toNotesQuery(view))).toEqual(view)
  })

  it.each(['status=active', 'status=x', 'category=x', 'page=0', 'page=-1', 'page=1.5', 'page=abc', 'page=1e99'])(
    '不正な値 %s は未指定として扱う',
    (query) => expect(parse(query)).toEqual(parse('')),
  )

  it('検索語は API の上限で切る', () => {
    expect(parse(`search=${'a'.repeat(300)}`).search).toHaveLength(200)
  })
})
