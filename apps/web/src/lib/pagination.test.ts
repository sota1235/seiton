import { describe, it, expect } from 'vitest'
import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { parsePageQuery, paginationOf, paginateInMemory } from './pagination'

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
