'use client'

import { TypeFilterSelect } from '@/components/type-filter-select'
import { SearchInput, Select } from '@/components/ui/field'
import type { ServiceTypeOption } from '@/components/service-type-select'
import type { InventoryTab } from './inventory-tabs'

export type LocationFilters = {
  search: string
  serviceId: string
  /** サービスに属するタイプ（Location はロケーションタイプ、Credential はキータイプ） */
  typeId: string
  linkStatus: string
  /** '' = 稼働中のみ（デフォルト） / 'archived' = アーカイブのみ / 'all' = すべて */
  status: string
}

export type CredentialFilters = {
  search: string
  serviceId: string
  /** サービスに属するタイプ（Location はロケーションタイプ、Credential はキータイプ） */
  typeId: string
  /** '' = 稼働中のみ（デフォルト） / 'archived' = アーカイブのみ / 'all' = すべて */
  status: string
}

type InventoryFiltersProps = {
  tab: InventoryTab
  locationFilters: LocationFilters
  credentialFilters: CredentialFilters
  onLocationFilterChange: (filters: LocationFilters) => void
  onCredentialFilterChange: (filters: CredentialFilters) => void
  /** 開いているタブに合わせた選択肢（types は Location ならロケーションタイプ、Credential ならキータイプ） */
  services: ServiceTypeOption[]
}

export function InventoryFilters({
  tab,
  locationFilters,
  credentialFilters,
  onLocationFilterChange,
  onCredentialFilterChange,
  services,
}: InventoryFiltersProps) {
  const { serviceId } = tab === 'locations' ? locationFilters : credentialFilters
  const types = services.find((svc) => svc.id === serviceId)?.types ?? []

  if (tab === 'locations') {
    const update = (changes: Partial<LocationFilters>) => onLocationFilterChange({ ...locationFilters, ...changes })
    return (
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          placeholder="名前か識別子で検索..."
          value={locationFilters.search}
          onChange={(e) => update({ search: e.target.value })}
          className={SEARCH_CLASS}
        />
        <ServiceSelect
          value={serviceId}
          onChange={(value) => update({ serviceId: value, typeId: '' })}
          services={services}
        />
        <TypeFilterSelect
          label="タイプ"
          value={locationFilters.typeId}
          onChange={(typeId) => update({ typeId })}
          serviceSelected={serviceId !== ''}
          types={types}
          className={SELECT_CLASS}
        />
        <Select
          aria-label="紐付け状態"
          value={locationFilters.linkStatus}
          onChange={(e) => update({ linkStatus: e.target.value })}
          className={SELECT_CLASS}
        >
          <option value="">すべての紐付け状態</option>
          <option value="linked">紐付け済み</option>
          <option value="unlinked">未紐付け</option>
        </Select>
        <StatusSelect value={locationFilters.status} onChange={(status) => update({ status })} />
      </div>
    )
  }

  const update = (changes: Partial<CredentialFilters>) => onCredentialFilterChange({ ...credentialFilters, ...changes })
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchInput
        placeholder="名前で検索..."
        value={credentialFilters.search}
        onChange={(e) => update({ search: e.target.value })}
        className={SEARCH_CLASS}
      />
      <ServiceSelect
        value={serviceId}
        onChange={(value) => update({ serviceId: value, typeId: '' })}
        services={services}
      />
      <TypeFilterSelect
        label="キータイプ"
        value={credentialFilters.typeId}
        onChange={(typeId) => update({ typeId })}
        serviceSelected={serviceId !== ''}
        types={types}
        className={SELECT_CLASS}
      />
      <StatusSelect value={credentialFilters.status} onChange={(status) => update({ status })} />
    </div>
  )
}

const SEARCH_CLASS = 'w-full sm:w-56'
const SELECT_CLASS = 'w-auto max-w-full'

function ServiceSelect({
  value,
  onChange,
  services,
}: {
  value: string
  onChange: (value: string) => void
  services: ServiceTypeOption[]
}) {
  return (
    <Select aria-label="サービス" value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_CLASS}>
      <option value="">すべてのサービス</option>
      {services.map((svc) => (
        <option key={svc.id} value={svc.id}>
          {svc.name}
        </option>
      ))}
    </Select>
  )
}

function StatusSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Select aria-label="ステータス" value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_CLASS}>
      <option value="">稼働中のみ</option>
      <option value="archived">アーカイブのみ</option>
      <option value="all">すべて</option>
    </Select>
  )
}
