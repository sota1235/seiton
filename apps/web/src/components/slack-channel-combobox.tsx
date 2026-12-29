'use client'

import { useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Input } from '@/components/ui/field'
import type { SlackChannel } from '@/lib/slack-channels'

/** 一度に表示する件数。数千件あると描画が重くなるため、残りは検索で絞り込んでもらう */
const MAX_VISIBLE = 100

export type SlackChannelComboboxProps = {
  id: string
  /** 社外と共有しているものは、選択中の名前の表示にだけ使い、選択肢には出さない */
  channels: SlackChannel[]
  /** 選択中のチャンネル ID。未選択は空文字 */
  value: string
  /** 渡すと、未選択に戻す選択肢をこの名前で先頭に出す */
  noneLabel?: string
  onSelect: (channelId: string) => void
}

export function slackChannelLabel({ name, isPrivate, isExternal }: SlackChannel): string {
  return `#${name}${isPrivate ? '（非公開）' : ''}${isExternal ? '（社外と共有）' : ''}`
}

export function SlackChannelCombobox({ id, channels, value, noneLabel, onSelect }: SlackChannelComboboxProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const query = search.trim().replace(/^#/, '').toLowerCase()
  const matched = channels.filter((channel) => !channel.isExternal && channel.name.toLowerCase().includes(query))
  const options = [
    ...(noneLabel && !query ? [{ id: '', label: noneLabel }] : []),
    ...matched.slice(0, MAX_VISIBLE).map((channel) => ({ id: channel.id, label: slackChannelLabel(channel) })),
  ]
  const hiddenCount = matched.length - MAX_VISIBLE

  const selected = channels.find((channel) => channel.id === value)
  const selectedLabel = selected
    ? slackChannelLabel(selected)
    : value
      ? `${value}（一覧にありません）`
      : (noneLabel ?? '')
  const listId = `${id}-list`
  const optionId = (index: number) => `${id}-option-${index}`

  function openList() {
    if (open) return
    setSearch('')
    setActiveIndex(0)
    setOpen(true)
  }

  function select(channelId: string) {
    onSelect(channelId)
    inputRef.current?.blur()
  }

  function move(index: number) {
    if (index < 0 || index >= options.length) return
    setActiveIndex(index)
    document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' })
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open || e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      move(activeIndex + (e.key === 'ArrowDown' ? 1 : -1))
    } else if (e.key === 'Enter') {
      // 選択だけを行い、フォームは送信しない
      e.preventDefault()
      const option = options[activeIndex]
      if (option) select(option.id)
    } else if (e.key === 'Escape') {
      inputRef.current?.blur()
    }
  }

  return (
    <div className="relative w-80 max-w-full">
      <Input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options.length > 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        value={open ? search : selectedLabel}
        placeholder="チャンネル名で検索..."
        onFocus={openList}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setSearch(e.target.value)
          setActiveIndex(0)
        }}
        onKeyDown={handleKeyDown}
        className="pr-9"
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      {open && (
        // 選択肢を押したときに入力欄のフォーカスが外れて、選ぶ前に閉じるのを防ぐ
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-10 mt-1 w-full bg-background border rounded-md shadow-lg max-h-60 overflow-y-auto"
        >
          <ul id={listId} role="listbox" aria-label="チャンネル">
            {options.map((option, index) => (
              <li
                key={option.id}
                id={optionId(index)}
                role="option"
                aria-selected={option.id === value}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => select(option.id)}
                className={`px-3 py-2 text-sm text-foreground cursor-pointer ${index === activeIndex ? 'bg-muted' : ''} ${option.id === value ? 'font-medium' : ''}`}
              >
                {option.label}
              </li>
            ))}
          </ul>
          {options.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">該当するチャンネルがありません</p>
          )}
          {hiddenCount > 0 && (
            <p className="px-3 py-2 text-xs text-muted-foreground">ほか {hiddenCount} 件。名前を入力して絞り込んでください</p>
          )}
        </div>
      )}
    </div>
  )
}
