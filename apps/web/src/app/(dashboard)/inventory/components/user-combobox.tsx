'use client'

import { useState, useEffect, useRef } from 'react'
import { ChevronDown, X } from 'lucide-react'

type UserOption = {
  id: string
  name: string
  email: string
}

type UserComboboxBaseProps = {
  users: UserOption[]
  currentUserId?: string | null
  excludeUserIds?: string[]
}

type UserComboboxSingleProps = UserComboboxBaseProps & {
  multiple?: false
  selectedUserId: string
  onSelect: (userId: string) => void
}

type UserComboboxMultiProps = UserComboboxBaseProps & {
  multiple: true
  selectedUserIds: string[]
  onChange: (userIds: string[]) => void
}

export type UserComboboxProps = UserComboboxSingleProps | UserComboboxMultiProps

export function UserCombobox(props: UserComboboxProps) {
  const { users, currentUserId, excludeUserIds = [] } = props

  const [search, setSearch] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const selectedIds = props.multiple ? props.selectedUserIds : (props.selectedUserId ? [props.selectedUserId] : [])

  const availableUsers = (users ?? [])
    .filter((u) => !excludeUserIds.includes(u.id))
    .filter((u) => !selectedIds.includes(u.id))
    .filter((u) => {
      if (!search) return true
      const q = search.toLowerCase()
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    })
    .sort((a, b) => {
      if (a.id === currentUserId) return -1
      if (b.id === currentUserId) return 1
      return 0
    })

  const selectedUser = props.multiple ? null : (users ?? []).find((u) => u.id === props.selectedUserId)

  function handleSelectUser(userId: string) {
    if (props.multiple) {
      props.onChange([...props.selectedUserIds, userId])
    } else {
      props.onSelect(userId)
    }
    setSearch('')
    setDropdownOpen(false)
  }

  function handleRemoveUser(userId: string) {
    if (props.multiple) {
      props.onChange(props.selectedUserIds.filter((id) => id !== userId))
    }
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
              if (!props.multiple && props.selectedUserId) {
                props.onSelect('')
              }
            }}
            onFocus={() => setDropdownOpen(true)}
            className="flex-1 text-sm px-3 py-1.5 bg-transparent outline-none text-gray-700 placeholder-gray-400"
            placeholder={selectedUser && !dropdownOpen ? '' : (selectedUser ? `${selectedUser.name} (${selectedUser.email})` : 'ユーザーを検索...')}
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
        {!props.multiple && selectedUser && !search && !dropdownOpen && (
          <div className="absolute inset-y-0 left-0 flex items-center px-3 pointer-events-none">
            <span className="text-sm text-gray-700">
              {selectedUser.name} ({selectedUser.email})
            </span>
          </div>
        )}
        {dropdownOpen && (
          <ul className="absolute z-10 mt-1 w-full bg-white border rounded-md shadow-lg max-h-48 overflow-y-auto">
            {availableUsers.length === 0 ? (
              <li className="px-3 py-2 text-sm text-gray-500">
                {search ? '該当するユーザーがいません' : '追加可能なユーザーがいません'}
              </li>
            ) : (
              availableUsers.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectUser(user.id)}
                    className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors"
                  >
                    <span>{user.name}</span>
                    <span className="text-gray-400 text-xs ml-1">({user.email})</span>
                    {user.id === currentUserId && (
                      <span className="text-blue-500 text-xs ml-1">- 自分</span>
                    )}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {props.multiple && props.selectedUserIds.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {props.selectedUserIds.map((uid) => {
            const user = (users ?? []).find((u) => u.id === uid)
            if (!user) return null
            return (
              <span
                key={uid}
                className="inline-flex items-center gap-1 text-xs bg-gray-100 text-gray-700 rounded-full px-2.5 py-1"
              >
                {user.name}
                <button
                  type="button"
                  onClick={() => handleRemoveUser(uid)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
