'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import type { SubmitResult } from '@/lib/api-error'
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table'

export type UserTeam = {
  id: string
  name: string
}

export type UserItem = {
  id: string
  name: string
  email: string
  role: string
  createdAt: string
  teams: UserTeam[]
}

export type UserTableProps = {
  items: UserItem[]
  currentUserId?: string
  canManageRoles?: boolean
  onRoleChange?: () => void
  /** 渡したときだけ「組織から外す」を出す */
  onRemove?: (id: string) => Promise<SubmitResult>
}

function ChangeRoleDialog({
  open,
  user,
  onClose,
  onRoleChange,
}: {
  open: boolean
  user: UserItem | null
  onClose: () => void
  onRoleChange?: () => void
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
      onRoleChange?.()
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
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{user?.name}</span> のロールを変更します。
        </p>
        <Field htmlFor="user-role" label="ロール">
          <Select id="user-role" value={selectedRole} onChange={(e) => setSelectedRole(e.target.value)}>
            <option value="admin">管理者</option>
            <option value="member">メンバー</option>
          </Select>
        </Field>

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

function RemoveUserDialog({
  user,
  onClose,
  onRemove,
}: {
  user: UserItem | null
  onClose: () => void
  onRemove: (id: string) => Promise<SubmitResult>
}) {
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleConfirm() {
    if (!user) return
    setRemoving(true)
    setError(null)
    const result = await onRemove(user.id)
    setRemoving(false)
    if (result.ok) onClose()
    else setError(result.error)
  }

  return (
    <ConfirmDialog
      open={user !== null}
      title="組織から外しますか？"
      error={error}
      confirmLabel="組織から外す"
      busyLabel="外しています..."
      isBusy={removing}
      onConfirm={handleConfirm}
      onCancel={() => {
        setError(null)
        onClose()
      }}
    >
      <div className="mb-4 space-y-3 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground [overflow-wrap:anywhere]">{user?.name}</span>{' '}
          はログインできなくなり、API トークンも失効します。もう一度入れるには、招待が必要です。
        </p>
        <p>
          チームと、Credential などの管理者からも外れます。この人だけが管理者だったものは、あなたが管理者を引き継ぎます。これまでの操作の履歴は残ります。
        </p>
      </div>
    </ConfirmDialog>
  )
}

export function UserTable({ items, currentUserId, canManageRoles, onRoleChange, onRemove }: UserTableProps) {
  const [removeTarget, setRemoveTarget] = useState<UserItem | null>(null)
  const hasActions = canManageRoles || onRemove !== undefined
  const [dialogUser, setDialogUser] = useState<UserItem | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  function handleOpenChangeRole(user: UserItem) {
    setDialogUser(user)
    setDialogOpen(true)
  }

  if (items.length === 0) {
    return <EmptyState message="ユーザーが見つかりませんでした。" />
  }

  return (
    <>
      <Table>
        <TableHead>
          <Th>名前</Th>
          <Th>ロール</Th>
          <Th>所属チーム</Th>
          <Th>メールアドレス</Th>
          {hasActions && (
            <Th>
              <span className="sr-only">操作</span>
            </Th>
          )}
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <Td className="min-w-40 font-medium text-foreground [overflow-wrap:anywhere]">{item.name}</Td>
              <Td className="whitespace-nowrap">{item.role === 'admin' ? '管理者' : 'メンバー'}</Td>
              <Td className="min-w-48 [overflow-wrap:anywhere]">{item.teams.map((team) => team.name).join('、') || '—'}</Td>
              <Td className="whitespace-nowrap">{item.email}</Td>
              {hasActions && (
                <Td>
                  {item.id !== currentUserId && (
                    <div className="flex justify-end gap-2">
                      {canManageRoles && (
                        <Button size="sm" onClick={() => handleOpenChangeRole(item)}>
                          ロールを変更
                        </Button>
                      )}
                      {onRemove && (
                        <Button size="sm" variant="danger" onClick={() => setRemoveTarget(item)}>
                          組織から外す
                        </Button>
                      )}
                    </div>
                  )}
                </Td>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <ChangeRoleDialog
        open={dialogOpen}
        user={dialogUser}
        onClose={() => setDialogOpen(false)}
        onRoleChange={onRoleChange}
      />
      {onRemove && (
        <RemoveUserDialog user={removeTarget} onClose={() => setRemoveTarget(null)} onRemove={onRemove} />
      )}
    </>
  )
}
