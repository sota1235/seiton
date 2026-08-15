'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useAdminDefault, type OrganizationUserOption } from '@/hooks/use-organization-users'
import {
  CredentialFields,
  EMPTY_CREDENTIAL_FIELDS,
  isCredentialFieldsComplete,
  type CredentialFieldValues,
} from '../../components/credential-fields'

export type EnrichmentFormData = CredentialFieldValues & {
  /** 未確定（ユーザー一覧の取得前・取得失敗）の場合は undefined。送信時は省略され作成者が管理者になる */
  adminUserIds: string[] | undefined
}

export type EnrichmentFormProps = {
  onSubmit: (data: EnrichmentFormData) => Promise<void>
  onCancel: () => void
  isSubmitting: boolean
  users: OrganizationUserOption[]
  currentUserId: string | null
  embedded?: boolean
}

export function EnrichmentForm({ onSubmit, onCancel, isSubmitting, users, currentUserId, embedded }: EnrichmentFormProps) {
  const [fields, setFields] = useState<CredentialFieldValues>(EMPTY_CREDENTIAL_FIELDS)
  // ユーザー一覧は呼び出し元が取得済みのため、ここでは既定値の適用だけを行う
  const { adminUserIds, setAdminUserIds } = useAdminDefault(true, currentUserId)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onSubmit({ ...fields, adminUserIds })
  }

  return (
    <form onSubmit={handleSubmit} className={embedded ? 'space-y-4' : 'border rounded-lg p-5 bg-white space-y-4'}>
      {!embedded && <h3 className="text-sm font-semibold text-gray-900">Credential 登録</h3>}

      <CredentialFields
        values={fields}
        onChange={setFields}
        adminUserIds={adminUserIds}
        onAdminUserIdsChange={setAdminUserIds}
        users={users}
        currentUserId={currentUserId}
      />

      <div className="flex items-center gap-2 justify-end pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          キャンセル
        </button>
        <button
          type="submit"
          disabled={isSubmitting || !isCredentialFieldsComplete(fields)}
          className="text-sm px-4 py-2 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
        >
          {isSubmitting ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              登録中...
            </span>
          ) : (
            '登録する'
          )}
        </button>
      </div>
    </form>
  )
}
