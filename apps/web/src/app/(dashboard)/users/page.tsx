'use client'

import { useEffect, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { apiErrorMessage, type SubmitResult } from '@/lib/api-error'
import { InvitationTable, type InvitationItem } from './components/invitation-table'
import { InviteUserDialog } from './components/invite-user-dialog'
import { UserTable } from './components/user-table'
import type { UserItem } from './components/user-table'

type Loaded = {
  users: UserItem[]
  currentUserId: string
  currentUserRole: UserRole
  invitations: InvitationItem[]
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as T
}

async function loadUsers(): Promise<Loaded> {
  const { items, ...current } = await getJson<{ items: UserItem[]; currentUserId: string; currentUserRole: UserRole }>(
    '/api/users',
  )
  const invitations = hasPermission(current.currentUserRole, 'user', 'invite')
    ? (await getJson<{ items: InvitationItem[] }>('/api/invitations')).items
    : []
  return { users: items, invitations, ...current }
}

export default function UsersPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [inviting, setInviting] = useState(false)

  function handleLoadError(err: unknown) {
    console.error(err)
    setLoadFailed(true)
  }

  function handleLoaded(next: Loaded) {
    setLoaded(next)
    setLoadFailed(false)
  }

  const reload = () => loadUsers().then(handleLoaded).catch(handleLoadError)

  useEffect(() => {
    loadUsers().then(handleLoaded).catch(handleLoadError)
  }, [])

  async function mutate(url: string, init: RequestInit, fallback: string): Promise<SubmitResult> {
    try {
      const res = await fetch(url, init)
      if (!res.ok) return { ok: false, error: await apiErrorMessage(res, fallback) }
    } catch (err) {
      console.error(err)
      return { ok: false, error: fallback }
    }
    await reload()
    return { ok: true }
  }

  const can = (action: 'invite' | 'manage_roles' | 'delete') =>
    loaded !== null && hasPermission(loaded.currentUserRole, 'user', action)

  return (
    <Page width="wide">
      <PageHeader
        title="Users"
        actions={
          can('invite') && (
            <Button variant="primary" onClick={() => setInviting(true)}>
              ユーザーを招待
            </Button>
          )
        }
      />

      {loadFailed ? (
        <LoadError onRetry={reload} />
      ) : !loaded ? (
        <LoadingIndicator />
      ) : (
        <div className="space-y-8">
          <UserTable
            items={loaded.users}
            currentUserId={loaded.currentUserId}
            canManageRoles={can('manage_roles')}
            onRoleChange={reload}
            onRemove={
              can('delete')
                ? (id) => mutate(`/api/users/${id}`, { method: 'DELETE' }, '組織から外せませんでした。')
                : undefined
            }
          />
          {loaded.invitations.length > 0 && (
            <InvitationTable
              items={loaded.invitations}
              onCancel={(id) =>
                mutate(`/api/invitations/${id}`, { method: 'DELETE' }, '招待を取り消せませんでした。')
              }
            />
          )}
        </div>
      )}

      <InviteUserDialog
        open={inviting}
        onClose={() => setInviting(false)}
        onInvite={(input) =>
          mutate(
            '/api/invitations',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(input),
            },
            '招待できませんでした。メールアドレスを確かめてください。',
          )
        }
      />
    </Page>
  )
}
