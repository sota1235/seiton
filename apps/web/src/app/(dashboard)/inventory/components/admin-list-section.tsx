'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Button, IconButton } from '@/components/ui/button'
import { Section, SectionCount } from '@/components/ui/section'

export type Admin = {
  userId: string
  name: string
  email: string
  /** 接続先のラベルから設定された管理者。外しても次のスキャンで元に戻るため、画面からは外せない */
  managedByLabel?: boolean
}

export type AdminListSectionProps = {
  admins: Admin[]
  onRemove: (userId: string) => void
  onAddClick: () => void
  isRemoving: boolean
  /** 最後の 1 人は外せないようにする */
  requireOne?: boolean
}

export function AdminListSection({ admins, onRemove, onAddClick, isRemoving, requireOne = false }: AdminListSectionProps) {
  const isLastOne = requireOne && admins.length <= 1

  return (
    <Section
      aria-label="管理者"
      title={
        <>
          管理者
          {admins.length > 0 && <SectionCount count={admins.length} />}
        </>
      }
      actions={
        <Button size="sm" icon={<Plus />} onClick={onAddClick}>
          管理者を追加
        </Button>
      }
    >
      {admins.length === 0 ? (
        <p className="text-sm text-muted-foreground">管理者がいません。</p>
      ) : (
        <ul className="divide-y">
          {admins.map((admin) => (
            <li key={admin.userId} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-sm">
                <span className="font-medium">{admin.name}</span>
                <span className="text-muted-foreground [overflow-wrap:anywhere]">{admin.email}</span>
                {admin.managedByLabel && <span className="text-xs text-muted-foreground">ラベルから設定</span>}
              </div>
              <IconButton
                label={`${admin.name} を管理者から外す`}
                icon={<Trash2 />}
                onClick={() => onRemove(admin.userId)}
                disabled={isRemoving || isLastOne || admin.managedByLabel === true}
                title={
                  admin.managedByLabel
                    ? '外すには、接続先のラベルを変更してからスキャンしてください'
                    : isLastOne
                      ? '最後の管理者は外せません'
                      : `${admin.name} を管理者から外す`
                }
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
