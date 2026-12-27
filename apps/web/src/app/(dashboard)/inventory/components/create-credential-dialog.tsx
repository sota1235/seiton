'use client'

import { useState } from 'react'
import { useAdminSelection } from '@/hooks/use-organization-users'
import type { SubmitResult } from '@/lib/api-error'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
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
  /** 開いたときの入力値。省略した項目は空になる */
  initialFields?: Partial<CredentialFieldValues>
}

export function CreateCredentialDialog({
  open,
  onClose,
  onSubmit,
  isSubmitting,
  initialFields,
}: CreateCredentialDialogProps) {
  const [fields, setFields] = useState<CredentialFieldValues>({ ...EMPTY_CREDENTIAL_FIELDS, ...initialFields })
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

        {submitError && <ErrorBanner message={submitError} />}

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

        <FormFooter
          onCancel={onClose}
          submitLabel="追加する"
          busyLabel="追加中..."
          isSubmitting={isSubmitting}
          disabled={!isCredentialFieldsComplete(fields)}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
