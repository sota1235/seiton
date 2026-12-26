'use client'

import { useState, useRef, useEffect } from 'react'
import { Search, ChevronDown } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'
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
    return (
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative w-full sm:w-auto">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="識別子で検索..."
            value={locationFilters.search}
            onChange={(e) =>
              onLocationFilterChange({ ...locationFilters, search: e.target.value })
            }
            className="text-sm border rounded-md pl-8 pr-3 py-1.5 bg-white text-gray-700 w-full sm:w-48"
          />
        </div>
        <select
          aria-label="サービス"
          value={locationFilters.serviceId}
          onChange={(e) =>
            onLocationFilterChange({ ...locationFilters, serviceId: e.target.value, typeId: '' })
          }
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 max-w-full"
        >
          <option value="">すべてのサービス</option>
          {services.map((svc) => (
            <option key={svc.id} value={svc.id}>
              {svc.name}
            </option>
          ))}
        </select>
        <TypeSelect
          label="タイプ"
          value={locationFilters.typeId}
          onChange={(typeId) => onLocationFilterChange({ ...locationFilters, typeId })}
          serviceSelected={serviceId !== ''}
          types={types}
        />
        <select
          aria-label="紐付け状態"
          value={locationFilters.linkStatus}
          onChange={(e) =>
            onLocationFilterChange({ ...locationFilters, linkStatus: e.target.value })
          }
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 max-w-full"
        >
          <option value="">すべての状態</option>
          <option value="linked">紐付け済み</option>
          <option value="unlinked">未紐付け</option>
        </select>
        <select
          aria-label="ステータス"
          value={locationFilters.status}
          onChange={(e) =>
            onLocationFilterChange({ ...locationFilters, status: e.target.value })
          }
          className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 max-w-full"
        >
          <option value="">稼働中のみ</option>
          <option value="archived">アーカイブのみ</option>
          <option value="all">すべて</option>
        </select>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <div className="relative w-full sm:w-auto">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          placeholder="名前で検索..."
          value={credentialFilters.search}
          onChange={(e) =>
            onCredentialFilterChange({ ...credentialFilters, search: e.target.value })
          }
          className="text-sm border rounded-md pl-8 pr-3 py-1.5 bg-white text-gray-700 w-full sm:w-48"
        />
      </div>
      <ServiceSelectDropdown
        value={credentialFilters.serviceId}
        onChange={(serviceId) =>
          onCredentialFilterChange({ ...credentialFilters, serviceId, typeId: '' })
        }
        services={services}
      />
      <TypeSelect
        label="キータイプ"
        value={credentialFilters.typeId}
        onChange={(typeId) => onCredentialFilterChange({ ...credentialFilters, typeId })}
        serviceSelected={serviceId !== ''}
        types={types}
      />
      <select
        aria-label="ステータス"
        value={credentialFilters.status}
        onChange={(e) =>
          onCredentialFilterChange({ ...credentialFilters, status: e.target.value })
        }
        className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 max-w-full"
      >
        <option value="">稼働中のみ</option>
        <option value="archived">アーカイブのみ</option>
        <option value="all">すべて</option>
      </select>
    </div>
  )
}

/** タイプはサービスごとに異なるため、サービスを選ぶまでは操作できない */
function TypeSelect({
  label,
  value,
  onChange,
  serviceSelected,
  types,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  serviceSelected: boolean
  types: { id: string; name: string }[]
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={!serviceSelected}
      title={serviceSelected ? undefined : `サービスを選ぶと${label}で絞り込めます`}
      className="text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 max-w-full disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400"
    >
      <option value="">すべての{label}</option>
      {types.map((type) => (
        <option key={type.id} value={type.id}>
          {type.name}
        </option>
      ))}
    </select>
  )
}

function ServiceSelectDropdown({
  value,
  onChange,
  services,
}: {
  value: string
  onChange: (value: string) => void
  services: { id: string; name: string }[]
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const selectedService = services.find((s) => s.id === value)

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 hover:bg-gray-50 transition-colors max-w-full"
      >
        {selectedService ? (
          <>
            <ServiceIcon serviceName={selectedService.name} className="w-4 h-4 shrink-0" />
            <span>{selectedService.name}</span>
          </>
        ) : (
          <span>すべてのサービス</span>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-gray-400 ml-1" />
      </button>
      {open && (
        <div className="absolute z-10 mt-1 w-48 bg-white border rounded-md shadow-lg py-1">
          <button
            type="button"
            onClick={() => { onChange(''); setOpen(false) }}
            className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-50 ${!value ? 'font-medium text-gray-900' : 'text-gray-700'}`}
          >
            すべてのサービス
          </button>
          {services.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => { onChange(s.id); setOpen(false) }}
              className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-50 flex items-center gap-1.5 ${value === s.id ? 'font-medium text-gray-900' : 'text-gray-700'}`}
            >
              <ServiceIcon serviceName={s.name} className="w-4 h-4 shrink-0" />
              <span>{s.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
