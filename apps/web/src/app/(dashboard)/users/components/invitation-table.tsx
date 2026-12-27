'use client'

import { useState } from 'react'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { SectionCount } from '@/components/ui/section'
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table'
import type { SubmitResult } from '@/lib/api-error'
import { formatDate } from '@/lib/utils'

export type InvitationItem = { id: string; email: string; role: string; createdAt: string }

export type InvitationTableProps = {
  items: InvitationItem[]
  onCancel: (id: string) => Promise<SubmitResult>
}

/** まだログインしていない人への招待 */
export function InvitationTable({ items, onCancel }: InvitationTableProps) {
  const [target, setTarget] = useState<InvitationItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleConfirm() {
    if (!target) return
    setBusy(true)
    setError(null)
    const result = await onCancel(target.id)
    setBusy(false)
    if (result.ok) setTarget(null)
    else setError(result.error)
  }

  return (
    <section data-testid="invitations">
      <h3 className="mb-3 text-sm font-semibold">
        招待中
        <SectionCount count={items.length} />
      </h3>
      <Table>
        <TableHead>
          <Th>メールアドレス</Th>
          <Th>ロール</Th>
          <Th>招待した日</Th>
          <Th>
            <span className="sr-only">操作</span>
          </Th>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <Td className="min-w-48 text-foreground [overflow-wrap:anywhere]">{item.email}</Td>
              <Td className="whitespace-nowrap">{item.role === 'admin' ? '管理者' : 'メンバー'}</Td>
              <Td className="whitespace-nowrap">{formatDate(item.createdAt)}</Td>
              <Td className="text-right">
                <Button
                  size="sm"
                  onClick={() => {
                    setError(null)
                    setTarget(item)
                  }}
                >
                  招待を取り消す
                </Button>
              </Td>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <ConfirmDialog
        open={target !== null}
        title="招待を取り消しますか？"
        error={error}
        confirmLabel="取り消す"
        busyLabel="取り消し中..."
        isBusy={busy}
        onConfirm={handleConfirm}
        onCancel={() => setTarget(null)}
      >
        <p className="mb-4 text-sm text-muted-foreground">
          <span className="font-medium text-foreground [overflow-wrap:anywhere]">{target?.email}</span>{' '}
          は、この招待では組織に入れなくなります。
        </p>
      </ConfirmDialog>
    </section>
  )
}
