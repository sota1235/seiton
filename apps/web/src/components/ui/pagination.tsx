import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './button'

export type PaginationProps = {
  page: number
  totalPages: number
  totalCount: number
  onChange: (page: number) => void
}

/** 一覧のページ送り。1 ページに収まるときは出さない */
export function Pagination({ page, totalPages, totalCount, onChange }: PaginationProps) {
  if (totalPages <= 1) return null
  return (
    <nav aria-label="ページ送り" className="mt-4 flex items-center justify-between gap-2">
      <Button icon={<ChevronLeft />} onClick={() => onChange(page - 1)} disabled={page <= 1}>
        前へ
      </Button>
      <span className="text-sm text-muted-foreground">
        {page} / {totalPages} ページ（全 {totalCount} 件）
      </span>
      <Button onClick={() => onChange(page + 1)} disabled={page >= totalPages}>
        次へ
        <ChevronRight />
      </Button>
    </nav>
  )
}
