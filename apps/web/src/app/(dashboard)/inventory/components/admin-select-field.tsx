'use client'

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
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">管理者</label>
      <UserCombobox
        multiple
        users={users}
        currentUserId={currentUserId}
        selectedUserIds={selectedUserIds}
        onChange={onChange}
      />
      {error ? (
        // 一覧を取得できなくても作成自体は続行できる（サーバー側で作成者が管理者になる）
        <p className="text-xs text-red-600 mt-1">
          {error}。このまま作成すると自分が管理者になります。
        </p>
      ) : (
        <p className="text-xs text-gray-400 mt-1">
          既定は自分。作成後の詳細画面からも変更できます。
        </p>
      )}
    </div>
  )
}
