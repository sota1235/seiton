'use client'

import { Dialog } from './dialog'
import { useState, useEffect, useMemo } from 'react'
import { LoadingIndicator } from './loading-indicator'
import { Button } from './ui/button'
import { SearchInput, Select } from './ui/field'
import { TypeFilterSelect } from './type-filter-select'
import type { ServiceTypeOption } from './service-type-select'

export type PickerCandidate = {
  id: string
  label: string
  sublabel: string | null
  /** 選択不可（既に追加済み等）。右側に disabledLabel が表示される */
  disabled: boolean
  /** typeFilterLabel を指定したときの絞り込みに使う */
  service?: { id: string; name: string }
  type?: { id: string; name: string }
}

/** 候補に含まれるサービスとタイプを、絞り込みの選択肢にする（該当のない選択肢は出さない） */
export function serviceTypeOptions(candidates: PickerCandidate[]): ServiceTypeOption[] {
  const services = new Map<string, { name: string; types: Map<string, string> }>()
  for (const { service, type } of candidates) {
    if (!service) continue
    const entry = services.get(service.id) ?? { name: service.name, types: new Map() }
    if (type) entry.types.set(type.id, type.name)
    services.set(service.id, entry)
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'ja')
  return [...services]
    .map(([id, { name, types }]) => ({
      id,
      name,
      types: [...types].map(([typeId, typeName]) => ({ id: typeId, name: typeName })).sort(byName),
    }))
    .sort(byName)
}

export type MultiSelectPickerDialogProps = {
  open: boolean
  title: string
  searchPlaceholder: string
  /** disabled 候補の右側に表示するラベル（例: 追加済み） */
  disabledLabel: string
  submitLabel: string
  submittingLabel: string
  candidates: PickerCandidate[]
  loading: boolean
  onClose: () => void
  /** 成功時 true を返す。失敗時は選択状態を保持する */
  onSubmit: (ids: string[]) => Promise<boolean>
  isSubmitting: boolean
  /**
   * 指定すると検索をサーバー側に委譲する。入力はデバウンスして通知され、
   * クライアント側の絞り込みは行わない（candidates は検索結果そのものとして扱う）。
   * ダイアログを開いた直後にも空文字で 1 度呼ばれるため、初期ロードもこの関数が担う
   */
  onQueryChange?: (query: string) => void
  /** 指定すると、候補の service / type での絞り込みを表示する。値はタイプの呼び名（例: キータイプ） */
  typeFilterLabel?: string
  /** 候補の上に出す案内（候補が全件ではないときなど） */
  notice?: string | null
}

/** 検索付きの複数選択ダイアログ。候補の追加系操作（ノート紐付け・メンバー追加等）で共用する */
export function MultiSelectPickerDialog({
  open, title, searchPlaceholder, disabledLabel, submitLabel, submittingLabel,
  candidates, loading, onClose, onSubmit, isSubmitting, onQueryChange, typeFilterLabel, notice,
}: MultiSelectPickerDialogProps) {
  const [query, setQuery] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [prevOpen, setPrevOpen] = useState(false)

  // 前回の検索・選択状態が残らないよう、開くタイミングでリセットする。
  // 閉じる経路は複数あり（成功時は親が open を false にするだけ）、
  // クローズ時のリセットでは成功経路でリセットが走らないため
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setQuery('')
      setServiceId('')
      setTypeId('')
      setSelected(new Set())
    }
  }

  // サーバー検索モード: 入力をデバウンスして親に通知する（開いた直後は空文字で即時通知）
  useEffect(() => {
    if (!onQueryChange || !open) return
    const timer = setTimeout(() => onQueryChange(query), query ? 300 : 0)
    return () => clearTimeout(timer)
  }, [onQueryChange, query, open])

  // 選択後に disabled へ変わった候補（例: 部分成功で紐付け済みになったノート）を除外した実効選択。
  // effect で state を同期すると cascading render になるため、描画時に導出する
  const effectiveSelected = useMemo(() => {
    const disabledIds = new Set(candidates.filter((c) => c.disabled).map((c) => c.id))
    return new Set([...selected].filter((id) => !disabledIds.has(id)))
  }, [candidates, selected])

  const filtered = useMemo(() => {
    // サーバー検索モードでは candidates が検索結果そのもの
    if (onQueryChange) return candidates
    const q = query.trim().toLowerCase()
    return candidates.filter((c) =>
      (!serviceId || c.service?.id === serviceId) &&
      (!typeId || c.type?.id === typeId) &&
      (!q || c.label.toLowerCase().includes(q) || (c.sublabel?.toLowerCase().includes(q) ?? false)),
    )
  }, [candidates, query, serviceId, typeId, onQueryChange])

  const services = useMemo(() => serviceTypeOptions(candidates), [candidates])

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  async function handleSubmit() {
    if (effectiveSelected.size === 0) return
    const ok = await onSubmit([...effectiveSelected])
    if (ok) setSelected(new Set())
  }

  return (
    <Dialog open={open} onClose={onClose} title={title} className="max-w-lg">

      <div className="p-5 space-y-3">
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label="候補を検索"
        />

        {typeFilterLabel && (
          <div className="grid grid-cols-2 gap-2">
            <Select
              aria-label="サービス"
              value={serviceId}
              onChange={(e) => {
                setServiceId(e.target.value)
                setTypeId('')
              }}
            >
              <option value="">すべてのサービス</option>
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name}
                </option>
              ))}
            </Select>
            <TypeFilterSelect
              label={typeFilterLabel}
              value={typeId}
              onChange={setTypeId}
              serviceSelected={serviceId !== ''}
              types={services.find((svc) => svc.id === serviceId)?.types ?? []}
            />
          </div>
        )}

        {notice && !loading && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}

        <div className="border rounded-md max-h-72 overflow-y-auto">
          {loading ? (
            <LoadingIndicator className="py-8" />
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">候補が見つかりませんでした。</p>
          ) : (
            <ul className="divide-y">
              {filtered.map((c) => (
                <li key={c.id}>
                  <label
                    className={`flex items-center gap-3 px-3 py-2 ${
                      c.disabled ? 'opacity-50' : 'hover:bg-muted/50 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={c.disabled || effectiveSelected.has(c.id)}
                      disabled={c.disabled}
                      onChange={() => toggle(c.id)}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm text-foreground truncate">{c.label}</span>
                      {c.sublabel && (
                        <span className="block text-xs text-muted-foreground truncate">{c.sublabel}</span>
                      )}
                    </span>
                    {c.disabled && (
                      <span className="ml-auto text-xs text-muted-foreground shrink-0">{disabledLabel}</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-muted-foreground">{effectiveSelected.size} 件選択中</span>
          <div className="flex items-center gap-2">
            <Button onClick={onClose}>キャンセル</Button>
            <Button
              variant="primary"
              onClick={handleSubmit}
              disabled={effectiveSelected.size === 0}
              busy={isSubmitting}
              busyLabel={submittingLabel}
            >
              {submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
