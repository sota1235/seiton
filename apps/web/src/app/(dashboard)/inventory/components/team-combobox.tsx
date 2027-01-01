'use client'

import { useState, useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'

type TeamOption = {
  id: string
  name: string
}

export type TeamComboboxProps = {
  /** 検索欄の id。ラベルと結び付ける */
  id?: string
  teams: TeamOption[]
  selectedTeamId: string
  onSelect: (teamId: string, teamName: string) => void
  error?: string | null
}

export function TeamCombobox({ id, teams, selectedTeamId, onSelect, error }: TeamComboboxProps) {
  const [search, setSearch] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const selectedTeam = teams.find((t) => t.id === selectedTeamId)

  /** 打ちかけの検索文字を捨てて閉じる。選んでいるチームは、別の候補を選ぶまで変わらない */
  function close() {
    setSearch('')
    setDropdownOpen(false)
  }

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        close()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const filteredTeams = teams.filter((t) => {
    if (!search) return true
    return t.name.toLowerCase().includes(search.toLowerCase())
  })

  // 選んでいるチームを外す候補。検索中は、候補を探す邪魔になるので出さない
  const options = selectedTeam && !search ? [{ id: '', name: '未設定' }, ...filteredTeams] : filteredTeams

  function handleSelectTeam(team: TeamOption) {
    onSelect(team.id, team.id ? team.name : '')
    close()
  }

  return (
    <div>
      <div
        ref={dropdownRef}
        className="relative"
        onBlur={(e) => {
          // キーボードで次の欄へ移ったときも閉じる
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close()
        }}
      >
        <div
          className="flex h-9 items-center border border-input rounded-md bg-background cursor-text focus-within:outline focus-within:outline-2 focus-within:outline-primary"
          onClick={() => {
            setDropdownOpen(true)
            searchInputRef.current?.focus()
          }}
        >
          <input
            id={id}
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setDropdownOpen(true)
            }}
            onFocus={() => setDropdownOpen(true)}
            className="min-w-0 flex-1 text-sm px-3 py-1.5 bg-transparent outline-none placeholder:text-muted-foreground"
            placeholder={selectedTeam && !dropdownOpen ? '' : (selectedTeam ? selectedTeam.name : 'チームを検索...')}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (dropdownOpen) {
                close()
              } else {
                setDropdownOpen(true)
                searchInputRef.current?.focus()
              }
            }}
            className="py-1.5 pl-2 pr-[11px] text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
        {selectedTeam && !search && !dropdownOpen && (
          <div className="absolute inset-y-0 left-0 flex items-center px-3 pointer-events-none">
            <span className="text-sm">{selectedTeam.name}</span>
          </div>
        )}
        {dropdownOpen && (
          <ul className="absolute z-10 mt-1 w-full bg-background border rounded-md shadow-lg max-h-48 overflow-y-auto">
            {options.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                {search ? '該当するチームがありません' : '選択可能なチームがありません'}
              </li>
            ) : (
              options.map((team) => (
                <li key={team.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectTeam(team)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-muted transition-colors"
                  >
                    {team.name}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {error && <p className="text-xs text-danger mt-1">{error}</p>}
    </div>
  )
}
