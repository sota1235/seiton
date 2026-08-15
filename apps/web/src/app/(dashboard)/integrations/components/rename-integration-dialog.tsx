'use client'

import { useRef, useEffect, useCallback, useId, useState } from 'react'
import { X } from 'lucide-react'
import { INTEGRATION_DISPLAY_NAME_MAX } from '@/lib/integration-schemas'

type RenameIntegrationDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  currentDisplayName: string
  onRenamed: () => void
}

export function RenameIntegrationDialog({
  open,
  onClose,
  integrationId,
  currentDisplayName,
  onRenamed,
}: RenameIntegrationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  // カードごとに 1 つずつレンダリングされるため、id は必ずインスタンス固有にする
  // （固定値だと 2 件目以降の input が label と結び付かない）
  const displayNameId = useId()
  const [displayName, setDisplayName] = useState(currentDisplayName)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // ダイアログを開くたびに現在の名前へ戻す
  useEffect(() => {
    if (open) {
      setDisplayName(currentDisplayName)
      setError(null)
    }
  }, [open, currentDisplayName])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
    } else {
      if (dialog.open) dialog.close()
    }
  }, [open])

  const handleCancel = useCallback(
    (e: Event) => {
      e.preventDefault()
      onClose()
    },
    [onClose],
  )

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.addEventListener('cancel', handleCancel)
    return () => dialog?.removeEventListener('cancel', handleCancel)
  }, [handleCancel])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = displayName.trim()
    if (!trimmed) {
      setError('表示名を入力してください')
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: trimmed }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(typeof data.error === 'string' ? data.error : '名称の変更に失敗しました')
        return
      }
      onRenamed()
      onClose()
    } catch {
      setError('名称の変更に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="bg-white rounded-lg shadow-xl w-full max-w-md p-0">
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-sm font-semibold text-gray-900">インテグレーションの名称変更</h3>
        <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label htmlFor={displayNameId} className="block text-xs font-medium text-gray-600 mb-1">
            表示名
          </label>
          <input
            id={displayNameId}
            type="text"
            required
            maxLength={INTEGRATION_DISPLAY_NAME_MAX}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700"
          />
          <p className="text-xs text-gray-400 mt-0.5">
            接続や認証情報には影響しません。画面上の表示だけが変わります。
          </p>
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
          >
            {isSaving ? '保存中...' : '保存する'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
