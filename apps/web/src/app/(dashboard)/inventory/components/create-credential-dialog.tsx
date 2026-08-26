'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useAdminSelection } from '@/hooks/use-organization-users'
import type { SubmitResult } from '@/lib/api-error'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import {
  CredentialFields,
  EMPTY_CREDENTIAL_FIELDS,
  isCredentialFieldsComplete,
  type CredentialFieldValues,
} from './credential-fields'

export type CreateCredentialFormData = CredentialFieldValues & {
  /** 未確定（ユーザー一覧の取得前・取得失敗）の場合は undefined。送信時は省略され作成者が管理者になる */
  adminUserIds: string[] | undefined
}

export type CreateCredentialDialogProps = {
  open: boolean
  onClose: () => void
  /** 失敗時は入力を保持し、返されたメッセージをダイアログ内に表示する */
  onSubmit: (data: CreateCredentialFormData) => Promise<SubmitResult>
  isSubmitting: boolean
}

export function CreateCredentialDialog({ open, onClose, onSubmit, isSubmitting }: CreateCredentialDialogProps) {
  const [fields, setFields] = useState<CredentialFieldValues>(EMPTY_CREDENTIAL_FIELDS)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const { users, currentUserId, adminUserIds, setAdminUserIds, usersError } = useAdminSelection(open)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    const result = await onSubmit({ ...fields, adminUserIds })
    if (!result.ok) {
      // 失敗時は入力を保持したまま、サーバーが返した理由をそのまま表示する
      setSubmitError(result.error)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Credential を追加" className="max-w-2xl">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <DocsLink slug="inventory/manual-registration" label="手動登録の手順を見る" />

        {submitError && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {submitError}
          </div>
        )}

        <CredentialFields
          values={fields}
          onChange={setFields}
          enabled={open}
          adminUserIds={adminUserIds}
          onAdminUserIdsChange={setAdminUserIds}
          users={users}
          currentUserId={currentUserId}
          usersError={usersError}
        />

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
            disabled={isSubmitting || !isCredentialFieldsComplete(fields)}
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
    </Dialog>
  )
}
