'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'

export type UserTeam = {
  id: string
  name: string
}

export type UserItem = {
  id: string
  name: string
  email: string
  role: string
  /** 無効化した時刻（ISO 8601）。有効なユーザーは null */
  deactivatedAt?: string | null
  createdAt: string
  teams: UserTeam[]
}

export type UserTableProps = {
  items: UserItem[]
  currentUserId?: string
  canManageRoles?: boolean
  /** 無効化・有効化の操作を表示する */
  canDeactivate?: boolean
  /** ロールの変更・無効化・有効化が成功したときに呼ばれる（一覧の再取得用） */
  onUsersChange?: () => void
}

type StatusAction = 'deactivate' | 'reactivate'

function roleLabel(role: string): string {
  return role === 'admin' ? '管理者' : 'メンバー'
}

function RoleBadge({ role }: { role: string }) {
  const isAdmin = role === 'admin'
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
        isAdmin
          ? 'bg-purple-100 text-purple-800'
          : 'bg-gray-100 text-gray-700'
      }`}
    >
      {roleLabel(role)}
    </span>
  )
}

function DeactivatedBadge({ deactivatedAt }: { deactivatedAt: string }) {
  return (
    <span
      title={`${formatDate(deactivatedAt)} に無効化`}
      className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap bg-red-100 text-red-800"
    >
      無効
    </span>
  )
}

function TeamBadges({ teams }: { teams: UserTeam[] }) {
  if (teams.length === 0) {
    return <span className="text-gray-400">--</span>
  }

  return (
    <div className="flex flex-wrap gap-1">
      {teams.map((team) => (
        <span
          key={team.id}
          className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800"
        >
          {team.name}
        </span>
      ))}
    </div>
  )
}

function ChangeRoleDialog({
  open,
  user,
  onClose,
  onUsersChange,
}: {
  open: boolean
  user: UserItem | null
  onClose: () => void
  onUsersChange?: () => void
}) {
  const router = useRouter()
  const [selectedRole, setSelectedRole] = useState('')
  const [updating, setUpdating] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    if (user) {
      setSelectedRole(user.role)
      setErrorMessage('')
    }
  }, [user])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!user || selectedRole === user.role) return

    setUpdating(true)
    setErrorMessage('')
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: selectedRole }),
      })
      if (!res.ok) {
        const body = await res.json()
        setErrorMessage(body.error || 'ロールの変更に失敗しました')
        return
      }
      onUsersChange?.()
      router.refresh()
      onClose()
    } catch {
      setErrorMessage('ロールの変更に失敗しました')
    } finally {
      setUpdating(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="ロールを変更" className="max-w-sm">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {errorMessage && <ErrorBanner message={errorMessage} />}
        <div>
          <p className="text-sm text-gray-600 mb-3">
            <span className="font-medium text-gray-900">{user?.name}</span> のロールを変更します。
          </p>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            ロール
          </label>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          >
            <option value="admin">管理者</option>
            <option value="member">メンバー</option>
          </select>
        </div>

        <FormFooter
          onCancel={onClose}
          submitLabel="変更する"
          busyLabel="変更中..."
          isSubmitting={updating}
          disabled={!user || selectedRole === user.role}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}

const STATUS_DIALOG_TEXT = {
  deactivate: {
    title: 'ユーザーを無効化',
    submitLabel: '無効化する',
    busyLabel: '無効化中...',
    failed: 'ユーザーの無効化に失敗しました',
  },
  reactivate: {
    title: 'ユーザーを有効化',
    submitLabel: '有効化する',
    busyLabel: '有効化中...',
    failed: 'ユーザーの有効化に失敗しました',
  },
} as const

/** 無効化・有効化の確認ダイアログ */
function UserStatusDialog({
  open,
  user,
  action,
  onClose,
  onUsersChange,
}: {
  open: boolean
  user: UserItem | null
  action: StatusAction
  onClose: () => void
  onUsersChange?: () => void
}) {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const text = STATUS_DIALOG_TEXT[action]

  useEffect(() => {
    if (open) setErrorMessage('')
  }, [open, user, action])

  async function handleSubmit() {
    if (!user) return

    setSubmitting(true)
    setErrorMessage('')
    try {
      const res = await fetch(`/api/users/${user.id}/${action}`, { method: 'POST' })
      // セッション切れでログイン画面へ転送された場合は JSON が返らないため、成功として扱わない
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.user) {
        // 入力の検証エラーは error がオブジェクトで返るため、文字列のときだけ表示する
        setErrorMessage(typeof body?.error === 'string' && body.error ? body.error : text.failed)
        return
      }
      onUsersChange?.()
      onClose()
    } catch {
      setErrorMessage(text.failed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={text.title} className="max-w-md">
      <div className="p-5 space-y-4">
        {errorMessage && <ErrorBanner message={errorMessage} />}
        <p className="text-sm text-gray-600">
          <span className="font-medium text-gray-900">{user?.name}</span>
          （{user?.email}）を{action === 'deactivate' ? '無効化' : '有効化'}します。
        </p>
        {action === 'deactivate' ? (
          <ul className="list-disc pl-5 space-y-1 text-sm text-gray-600">
            <li>seiton にサインインできなくなります。サインイン中の場合は、次の操作から使えなくなります。</li>
            <li>Credential の管理者やチームの所属などの登録内容は、そのまま残ります。</li>
            <li>あとから有効化できます。</li>
          </ul>
        ) : (
          <ul className="list-disc pl-5 space-y-1 text-sm text-gray-600">
            <li>再び seiton にサインインできるようになります。</li>
            <li>ロールは無効化の前と同じ（{roleLabel(user?.role ?? '')}）です。</li>
          </ul>
        )}

        <FormFooter
          onCancel={onClose}
          onSubmit={handleSubmit}
          submitLabel={text.submitLabel}
          busyLabel={text.busyLabel}
          isSubmitting={submitting}
          cancelDisabled={submitting}
          disabled={!user}
          variant={action === 'deactivate' ? 'danger' : 'primary'}
          className="pt-2"
        />
      </div>
    </Dialog>
  )
}

type ActionMenu = {
  user: UserItem
  top: number
  left: number
}

export function UserTable({
  items,
  currentUserId,
  canManageRoles,
  canDeactivate,
  onUsersChange,
}: UserTableProps) {
  const [dialogUser, setDialogUser] = useState<UserItem | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  // 無効化・有効化の確認ダイアログ。閉じた後も文言が変わらないよう、対象と操作は開くときにだけ更新する
  const [statusDialog, setStatusDialog] = useState<{ user: UserItem; action: StatusAction } | null>(null)
  const [statusDialogOpen, setStatusDialogOpen] = useState(false)
  const [actionMenu, setActionMenu] = useState<ActionMenu | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const showActions = canManageRoles || canDeactivate
  // 有効なユーザーを先に、無効化されたユーザーを後ろにまとめる（それぞれの中の順序は変えない）
  const orderedItems = [
    ...items.filter((item) => !item.deactivatedAt),
    ...items.filter((item) => item.deactivatedAt),
  ]

  useEffect(() => {
    if (!actionMenu) return

    function handleMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActionMenu(null)
      }
    }

    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [actionMenu])

  function handleToggleMenu(user: UserItem, buttonEl: HTMLButtonElement) {
    if (actionMenu?.user.id === user.id) {
      setActionMenu(null)
      return
    }
    const rect = buttonEl.getBoundingClientRect()
    setActionMenu({
      user,
      top: rect.bottom + 4,
      left: rect.right - 160,
    })
  }

  function handleOpenChangeRole(user: UserItem) {
    setActionMenu(null)
    setDialogUser(user)
    setDialogOpen(true)
  }

  function handleCloseDialog() {
    setDialogOpen(false)
  }

  function handleOpenStatusDialog(user: UserItem, action: StatusAction) {
    setActionMenu(null)
    setStatusDialog({ user, action })
    setStatusDialogOpen(true)
  }

  if (items.length === 0) {
    return <EmptyState message="ユーザーが見つかりませんでした。" />
  }

  return (
    <div className="relative">
      <div className="border rounded-lg overflow-x-auto">
        <table className="min-w-[800px] w-full text-sm">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-600">名前</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">メールアドレス</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">ロール</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">所属チーム</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">作成日</th>
              {showActions && (
                <th className="px-4 py-3 w-10" />
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {orderedItems.map((item) => (
              <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                <td className={`px-4 py-3 font-medium ${item.deactivatedAt ? 'text-gray-400' : 'text-gray-900'}`}>
                  {item.name}
                  {item.deactivatedAt && <DeactivatedBadge deactivatedAt={item.deactivatedAt} />}
                </td>
                <td className={`px-4 py-3 ${item.deactivatedAt ? 'text-gray-400' : 'text-gray-600'}`}>
                  {item.email}
                </td>
                <td className="px-4 py-3">
                  <RoleBadge role={item.role} />
                </td>
                <td className="px-4 py-3">
                  <TeamBadges teams={item.teams} />
                </td>
                <td className="px-4 py-3 text-gray-500 text-xs">
                  {formatDate(item.createdAt)}
                </td>
                {showActions && (
                  <td className="px-4 py-3">
                    {item.id !== currentUserId && (
                      <button
                        onClick={(e) => handleToggleMenu(item, e.currentTarget)}
                        aria-label={`${item.name} の操作`}
                        className="p-1 rounded hover:bg-gray-100 transition-colors text-gray-400 hover:text-gray-600"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {actionMenu && (
        <div
          ref={menuRef}
          className="fixed w-40 bg-white border rounded-md shadow-lg z-50"
          style={{ top: actionMenu.top, left: actionMenu.left }}
        >
          {canManageRoles && (
            <button
              onClick={() => handleOpenChangeRole(actionMenu.user)}
              className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
            >
              ロールを変更する
            </button>
          )}
          {canDeactivate &&
            (actionMenu.user.deactivatedAt ? (
              <button
                onClick={() => handleOpenStatusDialog(actionMenu.user, 'reactivate')}
                className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
              >
                有効化する
              </button>
            ) : (
              <button
                onClick={() => handleOpenStatusDialog(actionMenu.user, 'deactivate')}
                className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
              >
                無効化する
              </button>
            ))}
        </div>
      )}

      <ChangeRoleDialog
        open={dialogOpen}
        user={dialogUser}
        onClose={handleCloseDialog}
        onUsersChange={onUsersChange}
      />

      <UserStatusDialog
        open={statusDialogOpen}
        user={statusDialog?.user ?? null}
        action={statusDialog?.action ?? 'deactivate'}
        onClose={() => setStatusDialogOpen(false)}
        onUsersChange={onUsersChange}
      />
    </div>
  )
}
