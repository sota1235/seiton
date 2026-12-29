'use client'

import { useId } from 'react'
import { Field } from '@/components/ui/field'
import type { OrganizationUserOption } from '@/hooks/use-organization-users'
import { UserCombobox } from './user-combobox'

export type AdminSelectFieldProps = {
  users: OrganizationUserOption[]
  currentUserId: string | null
  selectedUserIds: string[]
  onChange: (userIds: string[]) => void
  error?: string | null
}

/**
 * 作成ダイアログ用の管理者選択フィールド。
 * 既定値はログイン中のユーザー自身で、他のメンバーを追加・削除できる
 */
export function AdminSelectField({
  users,
  currentUserId,
  selectedUserIds,
  onChange,
  error,
}: AdminSelectFieldProps) {
  const id = useId()
  return (
    <Field
      htmlFor={id}
      label="管理者"
      hint="既定は自分。作成後の詳細画面からも変更できます。"
      // 一覧を取得できなくても作成自体は続行できる（サーバー側で作成者が管理者になる）
      error={error ? `${error}。このまま作成すると自分が管理者になります。` : null}
    >
      <UserCombobox
        id={id}
        describedBy={`${id}-hint ${id}-error`}
        multiple
        users={users}
        currentUserId={currentUserId}
        selectedUserIds={selectedUserIds}
        onChange={onChange}
      />
    </Field>
  )
}
