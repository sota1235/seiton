'use client'

import { useState, useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'

type TeamOption = {
  id: string
  name: string
}

export type TeamComboboxProps = {
  teams: TeamOption[]
  selectedTeamId: string
  onSelect: (teamId: string, teamName: string) => void
  error?: string | null
}

export function TeamCombobox({ teams, selectedTeamId, onSelect, error }: TeamComboboxProps) {
  const [search, setSearch] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const selectedTeam = teams.find((t) => t.id === selectedTeamId)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const filteredTeams = teams.filter((t) => {
    if (!search) return true
    return t.name.toLowerCase().includes(search.toLowerCase())
  })

  function handleSelectTeam(team: TeamOption) {
    onSelect(team.id, team.name)
    setSearch('')
    setDropdownOpen(false)
  }

  return (
    <div>
      <div ref={dropdownRef} className="relative">
        <div
          className="flex items-center border rounded-md bg-white cursor-text"
          onClick={() => {
            setDropdownOpen(true)
            searchInputRef.current?.focus()
          }}
        >
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setDropdownOpen(true)
              if (selectedTeamId) onSelect('', '')
            }}
            onFocus={() => setDropdownOpen(true)}
            className="flex-1 text-sm px-3 py-1.5 bg-transparent outline-none text-gray-700 placeholder-gray-400"
            placeholder={selectedTeam && !dropdownOpen ? '' : (selectedTeam ? selectedTeam.name : 'チームを検索...')}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setDropdownOpen(!dropdownOpen)
              if (!dropdownOpen) searchInputRef.current?.focus()
            }}
            className="px-2 py-1.5 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
        {selectedTeam && !search && !dropdownOpen && (
          <div className="absolute inset-y-0 left-0 flex items-center px-3 pointer-events-none">
            <span className="text-sm text-gray-700">{selectedTeam.name}</span>
          </div>
        )}
        {dropdownOpen && (
          <ul className="absolute z-10 mt-1 w-full bg-white border rounded-md shadow-lg max-h-48 overflow-y-auto">
            {filteredTeams.length === 0 ? (
              <li className="px-3 py-2 text-sm text-gray-500">
                {search ? '該当するチームがありません' : '選択可能なチームがありません'}
              </li>
            ) : (
              filteredTeams.map((team) => (
                <li key={team.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectTeam(team)}
                    className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors"
                  >
                    {team.name}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  )
}
