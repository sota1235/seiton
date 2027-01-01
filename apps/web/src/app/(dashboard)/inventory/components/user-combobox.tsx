'use client'

import { useState, useEffect, useRef } from 'react'
import { ChevronDown, X } from 'lucide-react'

type UserOption = {
  id: string
  name: string
  email: string
}

type UserComboboxBaseProps = {
  /** 検索欄の id。ラベルと結び付ける */
  id?: string
  /** 補足やエラーの id。検索欄の `aria-describedby` に渡す */
  describedBy?: string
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
          className="flex h-9 items-center border border-input rounded-md bg-background cursor-text focus-within:outline focus-within:outline-2 focus-within:outline-primary"
          onClick={() => {
            setDropdownOpen(true)
            searchInputRef.current?.focus()
          }}
        >
          <input
            id={props.id}
            aria-describedby={props.describedBy}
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
            className="min-w-0 flex-1 text-sm px-3 py-1.5 bg-transparent outline-none placeholder:text-muted-foreground"
            placeholder={selectedUser && !dropdownOpen ? '' : (selectedUser ? `${selectedUser.name} (${selectedUser.email})` : 'ユーザーを検索...')}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setDropdownOpen(!dropdownOpen)
              if (!dropdownOpen) searchInputRef.current?.focus()
            }}
            className="py-1.5 pl-2 pr-[11px] text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
        {!props.multiple && selectedUser && !search && !dropdownOpen && (
          <div className="absolute inset-y-0 left-0 flex items-center px-3 pointer-events-none">
            <span className="text-sm">
              {selectedUser.name} ({selectedUser.email})
            </span>
          </div>
        )}
        {dropdownOpen && (
          <ul className="absolute z-10 mt-1 w-full bg-background border rounded-md shadow-lg max-h-48 overflow-y-auto">
            {availableUsers.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                {search ? '該当するユーザーがいません' : '追加可能なユーザーがいません'}
              </li>
            ) : (
              availableUsers.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectUser(user.id)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-muted transition-colors"
                  >
                    <span>{user.name}</span>
                    <span className="text-muted-foreground text-xs ml-1">({user.email})</span>
                    {user.id === currentUserId && (
                      <span className="text-muted-foreground text-xs ml-1">- 自分</span>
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
                className="inline-flex items-center gap-1 text-xs bg-muted rounded-full px-2.5 py-1"
              >
                {user.name}
                <button
                  type="button"
                  aria-label={`${user.name} を外す`}
                  onClick={() => handleRemoveUser(uid)}
                  className="text-muted-foreground hover:text-foreground transition-colors"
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
