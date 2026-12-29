'use client'

import { cn } from '@/lib/utils'
import { Select } from './ui/field'

type TypeFilterSelectProps = {
  /** 「タイプ」「キータイプ」など、画面での呼び名 */
  label: string
  value: string
  onChange: (value: string) => void
  serviceSelected: boolean
  types: { id: string; name: string }[]
  className?: string
}

/** タイプでの絞り込み。タイプはサービスごとに異なるため、サービスを選ぶまでは操作できない */
export function TypeFilterSelect({ label, value, onChange, serviceSelected, types, className }: TypeFilterSelectProps) {
  return (
    <Select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={!serviceSelected}
      title={serviceSelected ? undefined : `サービスを選ぶと${label}で絞り込めます`}
      className={cn('min-w-0', className)}
    >
      <option value="">すべての{label}</option>
      {types.map((type) => (
        <option key={type.id} value={type.id}>
          {type.name}
        </option>
      ))}
    </Select>
  )
}
