'use client'

import { useState } from 'react'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'

/**
 * インテグレーションの切断確認ダイアログ。
 * 検出データを残す（既定）か、一緒に削除するかを選ばせる（spec-inventory-lifecycle.md §8）
 */
export function DeleteIntegrationDialog({
  open,
  onClose,
  integrationName,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  integrationName: string
  onConfirm: (deleteAssociatedData: boolean) => void
}) {
  const [deleteAssociatedData, setDeleteAssociatedData] = useState(false)

  // ESC・ヘッダーの ×・キャンセルのどの経路で閉じても、破壊的なチェックを次回に持ち越さない
  function close() {
    setDeleteAssociatedData(false)
    onClose()
  }

  function confirm() {
    const value = deleteAssociatedData
    setDeleteAssociatedData(false)
    onConfirm(value)
  }

  return (
    <Dialog open={open} onClose={close} title="インテグレーションの切断" className="max-w-md p-0">

      <div className="p-5 space-y-4">
        <p className="text-sm text-gray-700">
          「{integrationName}」の接続を切断しますか？
        </p>

        <p className="text-xs text-gray-500">
          スキャンで検出した Location / Credential と、seiton が預かっていた認証情報の
          インベントリ記録は残ります（seiton への格納を表す Location は解消されます）。
          残った記録は「切断済み連携由来」の要対応として表示され、掃除やアーカイブの
          判断はあとから行えます。連携先サービス側のキーの失効を忘れずに行ってください。
        </p>

        <DocsLink slug="integrations/disconnect" label="連携先でのキー失効手順を見る" />

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={deleteAssociatedData}
            onChange={(e) => setDeleteAssociatedData(e.target.checked)}
            className="mt-0.5 rounded border-gray-300"
          />
          <span className="text-xs text-gray-600">
            スキャンで検出された Location / Credential も削除する
          </span>
        </label>

        {deleteAssociatedData && (
          <p className="text-xs text-amber-600">
            このインテグレーション経由で検出された NHI データと、自動登録された認証情報の
            Credential がすべて削除されます。この操作は取り消せません。
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
        <button
          onClick={close}
          className="px-4 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          キャンセル
        </button>
        <button
          onClick={confirm}
          className="px-4 py-1.5 text-xs rounded-md border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
        >
          切断する
        </button>
      </div>
    </Dialog>
  )
}
