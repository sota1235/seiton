import { describe, it, expect, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { fetchListPage, parseOptionalPageQuery, parsePageQuery, paginationOf, paginateInMemory } from './pagination'

function makeRequest(query: string): NextRequest {
  return new Request(`http://localhost/api/test${query}`) as unknown as NextRequest
}

describe('parsePageQuery', () => {
  it('未指定なら 1 ページ目・20 件', () => {
    expect(parsePageQuery(makeRequest(''))).toEqual({ page: 1, limit: 20 })
  })

  it('page / limit を数値に変換する', () => {
    expect(parsePageQuery(makeRequest('?page=3&limit=50'))).toEqual({ page: 3, limit: 50 })
  })

  it.each(['?page=0', '?page=-1', '?limit=101', '?page=abc'])('不正な値 %s は 400 を返す', async (query) => {
    const res = parsePageQuery(makeRequest(query))
    expect(res).toBeInstanceOf(NextResponse)
    expect((res as NextResponse).status).toBe(400)
  })
})

describe('paginationOf', () => {
  it('総件数から総ページ数を求める', () => {
    expect(paginationOf({ page: 2, limit: 20 }, 41)).toEqual({ page: 2, limit: 20, totalCount: 41, totalPages: 3 })
    expect(paginationOf({ page: 1, limit: 20 }, 0)).toEqual({ page: 1, limit: 20, totalCount: 0, totalPages: 0 })
  })
})

describe('parseOptionalPageQuery', () => {
  it('page も limit もなければ null、どちらかがあれば残りを既定値で補う', () => {
    expect(parseOptionalPageQuery(makeRequest('?search=a'))).toBeNull()
    expect(parseOptionalPageQuery(makeRequest('?page=2'))).toEqual({ page: 2, limit: 20 })
    expect(parseOptionalPageQuery(makeRequest('?limit=50'))).toEqual({ page: 1, limit: 50 })
  })
})

describe('fetchListPage', () => {
  const all = Array.from({ length: 1001 }, (_, i) => i)
  const finder = (rows: number[]) =>
    vi.fn(async ({ limit, offset }: { limit: number; offset: number }) => rows.slice(offset, offset + limit))

  it('ページの指定があれば、その範囲と総件数を返す', async () => {
    expect(await fetchListPage({ page: 3, limit: 2 }, finder(all.slice(0, 5)), async () => 5)).toEqual({
      rows: [4],
      pageInfo: { pagination: { page: 3, limit: 2, totalCount: 5, totalPages: 3 } },
    })
  })

  it('指定がなければ上限の 1000 件で切り、続きがあるかを知らせる。件数は数えない', async () => {
    const countRows = vi.fn()
    const over = await fetchListPage(null, finder(all), countRows)
    expect(over.rows).toEqual(all.slice(0, 1000))
    expect(over.pageInfo).toEqual({ hasMore: true })

    const exact = await fetchListPage(null, finder(all.slice(0, 1000)), countRows)
    expect(exact.rows).toHaveLength(1000)
    expect(exact.pageInfo).toEqual({ hasMore: false })
    expect(countRows).not.toHaveBeenCalled()
  })
})

describe('paginateInMemory', () => {
  const items = Array.from({ length: 25 }, (_, i) => i)

  it('指定ページ分を切り出し、ページ情報を返す', () => {
    expect(paginateInMemory(items, { page: 2, limit: 10 })).toEqual({
      items: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
      pagination: { page: 2, limit: 10, totalCount: 25, totalPages: 3 },
    })
  })

  it('最終ページは残りだけを返す', () => {
    expect(paginateInMemory(items, { page: 3, limit: 10 }).items).toEqual([20, 21, 22, 23, 24])
  })

  it('範囲外のページは空を返す', () => {
    expect(paginateInMemory(items, { page: 4, limit: 10 }).items).toEqual([])
  })
})
