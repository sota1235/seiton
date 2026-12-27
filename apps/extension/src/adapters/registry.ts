import type { SiteAdapter } from './types'
import { notionAdapter } from './notion'
import { notionTokensAdapter } from './notion/tokens'

// 対応 SaaS のアダプタ一覧。新しい SaaS の追加 = adapters/<id>/ を作ってここに1行
export const adapters: SiteAdapter[] = [notionAdapter, notionTokensAdapter]

/** URL に対応するアダプタを返す。未対応ページなら null */
export function findAdapter(url: string): SiteAdapter | null {
  return adapters.find((adapter) => adapter.urlPrefixes.some((p) => url.startsWith(p))) ?? null
}

export function findAdapterById(id: string): SiteAdapter | null {
  return adapters.find((adapter) => adapter.id === id) ?? null
}
