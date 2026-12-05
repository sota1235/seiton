import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'

const DEFAULT_PAGE_SIZE = 20

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
})

export type PageQuery = { page: number; limit: number }

export type Pagination = PageQuery & { totalCount: number; totalPages: number }

/**
 * クエリ文字列の page / limit を検証する（既定は 1 ページ目・20 件）。
 * 不正な値なら 400 のレスポンスを返すので、呼び出し側はそれをそのまま返す。
 */
export function parsePageQuery(req: NextRequest): PageQuery | NextResponse {
  const parsed = paginationQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }
  return { page: parsed.data.page ?? 1, limit: parsed.data.limit ?? DEFAULT_PAGE_SIZE }
}

/** レスポンスに含めるページ情報 */
export function paginationOf({ page, limit }: PageQuery, totalCount: number): Pagination {
  return { page, limit, totalCount, totalPages: Math.ceil(totalCount / limit) }
}

/** 取得済みの全件から 1 ページ分を切り出す（複数クエリの結果を結合した一覧向け） */
export function paginateInMemory<T>(items: T[], query: PageQuery): { items: T[]; pagination: Pagination } {
  const offset = (query.page - 1) * query.limit
  return {
    items: items.slice(offset, offset + query.limit),
    pagination: paginationOf(query, items.length),
  }
}
