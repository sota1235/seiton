import { parsePageParam } from '@/lib/page-param'
import type { InventoryTab } from './components/inventory-tabs'
import type { CredentialFilters, LocationFilters } from './components/inventory-filters'

/** 一覧の表示状態（開いているタブ、タブごとの絞り込み、開いているタブのページ） */
export type InventoryView = {
  tab: InventoryTab
  locationFilters: LocationFilters
  credentialFilters: CredentialFilters
  page: number
}

// 一覧 API の入力上限（検索 200 文字・ID 36 文字）に合わせる。超えた値を送ると 400 になり一覧が出ない
const MAX_SEARCH_LENGTH = 200
const MAX_ID_LENGTH = 36

const STATUSES = ['archived', 'all']
const LINK_STATUSES = ['linked', 'unlinked']

function oneOf(value: string | null, allowed: string[]): string {
  return value !== null && allowed.includes(value) ? value : ''
}

function idOrEmpty(value: string | null): string {
  return value !== null && value.length <= MAX_ID_LENGTH ? value : ''
}

/**
 * URL のクエリから一覧の表示状態を復元する。不正な値は未指定として扱う。
 * クエリは開いているタブの絞り込みだけを表すため、もう一方のタブは初期状態になる
 */
export function parseInventoryView(params: Pick<URLSearchParams, 'get'>): InventoryView {
  const tab: InventoryTab = params.get('tab') === 'credentials' ? 'credentials' : 'locations'
  const serviceId = idOrEmpty(params.get('serviceId'))
  const common = {
    search: (params.get('search') ?? '').slice(0, MAX_SEARCH_LENGTH),
    serviceId,
    // タイプはサービスに属するため、サービスの指定がなければ無視する
    typeId: serviceId ? idOrEmpty(params.get('typeId')) : '',
    status: oneOf(params.get('status'), STATUSES),
  }
  const empty = { search: '', serviceId: '', typeId: '', status: '' }

  return {
    tab,
    locationFilters:
      tab === 'locations'
        ? { ...common, linkStatus: oneOf(params.get('linkStatus'), LINK_STATUSES) }
        : { ...empty, linkStatus: '' },
    credentialFilters: tab === 'credentials' ? common : empty,
    page: parsePageParam(params.get('page')),
  }
}

/** 一覧の表示状態をクエリ文字列にする。未指定の絞り込みは含めない */
export function toInventoryQuery(view: InventoryView): string {
  const params = new URLSearchParams({ tab: view.tab })
  const filters = view.tab === 'locations' ? view.locationFilters : view.credentialFilters
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value)
  }
  if (view.page > 1) params.set('page', String(view.page))
  return params.toString()
}
