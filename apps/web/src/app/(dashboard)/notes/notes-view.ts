import { NOTE_CATEGORY_OPTIONS } from '@/lib/constants'

/** 一覧の表示状態（検索・絞り込み・ページ） */
export type NotesView = {
  search: string
  /** '' = アーカイブを除く（デフォルト） / 'archived' = アーカイブのみ / 'all' = すべて */
  status: string
  category: string
  page: number
}

const MAX_SEARCH_LENGTH = 200
const STATUSES = ['archived', 'all']

/** URL のクエリから一覧の表示状態を復元する。不正な値は未指定として扱う */
export function parseNotesView(params: Pick<URLSearchParams, 'get'>): NotesView {
  const status = params.get('status') ?? ''
  const category = params.get('category') ?? ''
  const page = Number(params.get('page'))
  return {
    search: (params.get('search') ?? '').slice(0, MAX_SEARCH_LENGTH),
    status: STATUSES.includes(status) ? status : '',
    category: NOTE_CATEGORY_OPTIONS.some((option) => option.value === category) ? category : '',
    page: Number.isSafeInteger(page) && page > 1 ? page : 1,
  }
}

/** 一覧の表示状態をクエリ文字列にする。未指定の項目は含めない */
export function toNotesQuery(view: NotesView): string {
  const params = new URLSearchParams()
  if (view.search) params.set('search', view.search)
  if (view.status) params.set('status', view.status)
  if (view.category) params.set('category', view.category)
  if (view.page > 1) params.set('page', String(view.page))
  return params.toString()
}
