'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Loader2, X, ChevronDown } from 'lucide-react'

export type OrganizationUser = {
  id: string
  name: string
  email: string
}

export type AddAdminDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (userId: string) => Promise<void>
  isSubmitting: boolean
  existingAdminIds: string[]
  users: OrganizationUser[]
  currentUserId?: string | null
}

export function AddAdminDialog({
  open,
  onClose,
  onSubmit,
  isSubmitting,
  existingAdminIds,
  users,
  currentUserId,
}: AddAdminDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selectedUserId, setSelectedUserId] = useState('')
  const [search, setSearch] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [prevOpen, setPrevOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setSelectedUserId('')
      setSearch('')
      setDropdownOpen(false)
    }
  }

  const availableUsers = (users ?? [])
    .filter((u) => !existingAdminIds.includes(u.id))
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

  const selectedUser = (users ?? []).find((u) => u.id === selectedUserId)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleCancel = useCallback((e: Event) => {
    e.preventDefault()
    onClose()
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUserId) return
    await onSubmit(selectedUserId)
  }

  function handleSelectUser(userId: string) {
    setSelectedUserId(userId)
    setSearch('')
    setDropdownOpen(false)
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-md">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">管理者を追加</h3>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            ユーザー <span className="text-red-500">*</span>
          </label>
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
                  if (selectedUserId) setSelectedUserId('')
                }}
                onFocus={() => setDropdownOpen(true)}
                className="flex-1 text-sm px-3 py-1.5 bg-transparent outline-none text-gray-700 placeholder-gray-400"
                placeholder={selectedUser ? `${selectedUser.name} (${selectedUser.email})` : 'ユーザーを検索...'}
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
            {selectedUser && !search && !dropdownOpen && (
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
        </div>

        <div className="flex items-center gap-2 justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !selectedUserId}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                追加中...
              </span>
            ) : (
              '追加する'
            )}
          </button>
        </div>
      </form>
    </dialog>
  )
}
