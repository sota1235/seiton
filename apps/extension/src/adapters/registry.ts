import type { SiteAdapter } from './types'
import { notionAdapter } from './notion'
import { notionTokensAdapter } from './notion/tokens'

// 対応 SaaS のアダプタ一覧。新しい SaaS の追加 = adapters/<id>/ を作ってここに1行
export const adapters: SiteAdapter[] = [notionAdapter, notionTokensAdapter]

/** URL の一覧ページに対応するアダプタを返す。未対応ページなら null */
export function findAdapter(url: string): SiteAdapter | null {
  if (!URL.canParse(url)) return null
  const { origin, pathname } = new URL(url)
  const page = `${origin}${pathname.replace(/\/+$/, '')}`
  return adapters.find((adapter) => adapter.listPages.includes(page)) ?? null
}

export function findAdapterById(id: string): SiteAdapter | null {
  return adapters.find((adapter) => adapter.id === id) ?? null
}
