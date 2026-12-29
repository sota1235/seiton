'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ErrorBanner } from '@/components/error-banner'
import { ListLimitNotice } from '@/components/list-limit-notice'
import { LoadingIndicator } from '@/components/loading-indicator'
import { SearchInput, Select } from '@/components/ui/field'
import { TypeFilterSelect } from '@/components/type-filter-select'
import type { ServiceTypeOption } from '@/components/service-type-select'

export type LinkCandidateFilters = {
  search: string
  serviceId: string
  typeId: string
}

export const EMPTY_LINK_CANDIDATE_FILTERS: LinkCandidateFilters = { search: '', serviceId: '', typeId: '' }

const SEARCH_DEBOUNCE_MS = 300

type LinkCandidatePickerProps<T extends { id: string }> = {
  /** 候補を返す一覧 API。固定の条件はクエリに含める（例: /api/inventory/locations?linkStatus=unlinked） */
  endpoint: string
  /** サービスとタイプの絞り込み。候補の種別が決まっていて、選ばせないときは省略する */
  typeFilter?: {
    /** タイプの絞り込みに使う API のパラメータ名 */
    param: 'typeId' | 'keyTypeId'
    label: string
    services: ServiceTypeOption[]
  }
  /** タブを切り替えても保持できるよう、呼び出し側で持つ */
  filters: LinkCandidateFilters
  onFiltersChange: (filters: LinkCandidateFilters) => void
  searchPlaceholder: string
  /** 候補の呼び名（「Credential」「Location」） */
  itemLabel: string
  /** 絞り込んでいないのに候補がないときの文言 */
  emptyMessage: string
  disabled: boolean
  onSelect: (item: T) => void
  renderItem: (item: T) => ReactNode
}

/** 紐付ける Credential / Location を、サービス・タイプ・名前で絞り込んで選ぶ */
export function LinkCandidatePicker<T extends { id: string }>({
  endpoint,
  typeFilter,
  filters,
  onFiltersChange,
  searchPlaceholder,
  itemLabel,
  emptyMessage,
  disabled,
  onSelect,
  renderItem,
}: LinkCandidatePickerProps<T>) {
  const { search, serviceId, typeId } = filters
  const [items, setItems] = useState<T[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const typeParam = typeFilter?.param
  const fetchedSearch = useRef(search)

  useEffect(() => {
    // 条件が変わったら前のリクエストを取り消し、古い条件の結果で候補が上書きされないようにする
    const controller = new AbortController()

    async function load() {
      fetchedSearch.current = search
      try {
        const [path, query] = endpoint.split('?')
        const params = new URLSearchParams(query)
        if (search) params.set('search', search)
        if (serviceId) params.set('serviceId', serviceId)
        if (typeId && typeParam) params.set(typeParam, typeId)
        const res = await fetch(`${path}?${params}`, { signal: controller.signal })
        if (!res.ok) throw new Error('Failed to fetch')
        const data = await res.json()
        if (controller.signal.aborted) return
        setItems(data.items ?? [])
        setHasMore(data.hasMore === true)
        setFailed(false)
      } catch (err) {
        if (controller.signal.aborted) return
        console.error(err)
        setItems([])
        setFailed(true)
      }
      setLoading(false)
    }

    // 1 文字ごとに取得しないよう、検索欄の入力だけ少し待つ
    const timer = setTimeout(load, search === fetchedSearch.current ? 0 : SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [endpoint, typeParam, search, serviceId, typeId])

  const types = typeFilter?.services.find((svc) => svc.id === serviceId)?.types ?? []
  const isFiltered = search !== '' || serviceId !== ''

  return (
    <div className="p-5">
      <SearchInput
        aria-label={`${itemLabel} を検索`}
        value={search}
        onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
        maxLength={200}
        className="mb-2"
        placeholder={searchPlaceholder}
      />
      {typeFilter && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <Select
            aria-label="サービス"
            value={serviceId}
            onChange={(e) => onFiltersChange({ ...filters, serviceId: e.target.value, typeId: '' })}
          >
            <option value="">すべてのサービス</option>
            {typeFilter.services.map((svc) => (
              <option key={svc.id} value={svc.id}>
                {svc.name}
              </option>
            ))}
          </Select>
          <TypeFilterSelect
            label={typeFilter.label}
            value={typeId}
            onChange={(value) => onFiltersChange({ ...filters, typeId: value })}
            serviceSelected={serviceId !== ''}
            types={types}
          />
        </div>
      )}

      {hasMore && !loading && !failed && <ListLimitNotice count={items.length} className="mb-2" />}

      <div className="max-h-64 overflow-y-auto">
        {loading ? (
          <LoadingIndicator className="py-8 text-sm text-muted-foreground" />
        ) : failed ? (
          <ErrorBanner message={`${itemLabel} の取得に失敗しました。通信環境を確認して再度お試しください。`} />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            {isFiltered ? `該当する ${itemLabel} がありません。` : emptyMessage}
          </p>
        ) : (
          <ul className="divide-y">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  disabled={disabled}
                  className="w-full px-2 py-3 text-left transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                >
                  {renderItem(item)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
