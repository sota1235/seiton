'use client'

type TypeFilterSelectProps = {
  /** 「タイプ」「キータイプ」など、画面での呼び名 */
  label: string
  value: string
  onChange: (value: string) => void
  serviceSelected: boolean
  types: { id: string; name: string }[]
}

/** タイプでの絞り込み。タイプはサービスごとに異なるため、サービスを選ぶまでは操作できない */
export function TypeFilterSelect({ label, value, onChange, serviceSelected, types }: TypeFilterSelectProps) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={!serviceSelected}
      title={serviceSelected ? undefined : `サービスを選ぶと${label}で絞り込めます`}
      className="min-w-0 text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 max-w-full disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400"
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
