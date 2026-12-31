import type { SiteAdapter } from './types'
import { notionAdapter } from './notion'
import { notionConnectionAdapter } from './notion/connection'
import { notionTokensAdapter } from './notion/tokens'

// 対応 SaaS のアダプタ一覧。新しい SaaS の追加 = adapters/<id>/ を作ってここに1行
export const adapters: SiteAdapter[] = [notionAdapter, notionConnectionAdapter, notionTokensAdapter]

function pageOf(url: string): string | null {
  if (!URL.canParse(url)) return null
  const { origin, pathname } = new URL(url)
  return `${origin}${pathname.replace(/\/+$/, '')}`
}

/** URL の一覧ページに対応するアダプタを返す。詳細ページと未対応ページなら null */
export function findListAdapter(url: string): SiteAdapter | null {
  const page = pageOf(url)
  return adapters.find((adapter) => page !== null && adapter.listPages.includes(page)) ?? null
}

/** URL の一覧ページか詳細ページに対応するアダプタを返す。未対応ページなら null */
export function findAdapter(url: string): SiteAdapter | null {
  const parent = pageOf(url)?.replace(/\/[^/]+$/, '')
  return (
    findListAdapter(url) ??
    adapters.find((adapter) => parent !== undefined && adapter.detailPages?.includes(parent)) ??
    null
  )
}

export function findAdapterById(id: string): SiteAdapter | null {
  return adapters.find((adapter) => adapter.id === id) ?? null
}
