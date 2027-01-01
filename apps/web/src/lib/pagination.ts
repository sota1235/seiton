import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'

const DEFAULT_PAGE_SIZE = 20

/** ページの指定がないときに一覧 API が返す件数の上限。超えた分は返さず、hasMore で知らせる */
export const MAX_UNPAGED_ITEMS = 1000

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

/** page / limit のどちらも指定がなければ null。ページの指定が任意の一覧 API で使う */
export function parseOptionalPageQuery(req: NextRequest): PageQuery | null | NextResponse {
  const { searchParams } = new URL(req.url)
  return searchParams.has('page') || searchParams.has('limit') ? parsePageQuery(req) : null
}

/**
 * ページの指定が任意の一覧を取得する。指定があればその 1 ページと pagination を、
 * なければ上限までの行と hasMore を返す（候補の選択や、ページを指定しない CLI のため）
 */
export async function fetchListPage<T>(
  query: PageQuery | null,
  findRows: (range: { limit: number; offset: number }) => Promise<T[]>,
  countRows: () => Promise<number>,
): Promise<{ rows: T[]; pageInfo: { pagination: Pagination } | { hasMore: boolean } }> {
  if (!query) {
    const rows = await findRows({ limit: MAX_UNPAGED_ITEMS + 1, offset: 0 })
    return { rows: rows.slice(0, MAX_UNPAGED_ITEMS), pageInfo: { hasMore: rows.length > MAX_UNPAGED_ITEMS } }
  }
  const [rows, totalCount] = await Promise.all([
    findRows({ limit: query.limit, offset: (query.page - 1) * query.limit }),
    countRows(),
  ])
  return { rows, pageInfo: { pagination: paginationOf(query, totalCount) } }
}

/** 取得済みの全件から 1 ページ分を切り出す（複数クエリの結果を結合した一覧向け） */
export function paginateInMemory<T>(items: T[], query: PageQuery): { items: T[]; pagination: Pagination } {
  const offset = (query.page - 1) * query.limit
  return {
    items: items.slice(offset, offset + query.limit),
    pagination: paginationOf(query, items.length),
  }
}
