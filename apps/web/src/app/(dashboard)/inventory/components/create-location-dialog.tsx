'use client'

import { useState } from 'react'
import type { SubmitResult } from '@/lib/api-error'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { DocsLink } from '@/components/docs-link'
import { ManualLocationFields, useManualLocationForm, type ManualLocationFormData } from './manual-location-fields'

export type CreateLocationFormData = ManualLocationFormData

export type CreateLocationDialogProps = {
  open: boolean
  onClose: () => void
  /** 失敗時は入力を保持し、返されたメッセージをダイアログ内に表示する */
  onSubmit: (data: CreateLocationFormData) => Promise<SubmitResult>
  isSubmitting: boolean
}

export function CreateLocationDialog({ open, onClose, onSubmit, isSubmitting }: CreateLocationDialogProps) {
  const form = useManualLocationForm(open)
  const [submitError, setSubmitError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    const result = await onSubmit(form.values)
    if (!result.ok) {
      // 失敗時は入力を保持したまま、サーバーが返した理由をそのまま表示する
      setSubmitError(result.error)
      return
    }
    form.reset()
  }

  return (
    <Dialog open={open} onClose={onClose} title="Location を手動追加" className="max-w-md">

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <DocsLink slug="inventory/manual-registration" label="手動登録の手順を見る" />

        {submitError && <ErrorBanner message={submitError} />}

        <ManualLocationFields form={form} />

        <FormFooter
          onCancel={onClose}
          submitLabel="追加する"
          busyLabel="追加中..."
          isSubmitting={isSubmitting}
          disabled={!form.isComplete}
          className="pt-2"
        />
      </form>
    </Dialog>
  )
}
