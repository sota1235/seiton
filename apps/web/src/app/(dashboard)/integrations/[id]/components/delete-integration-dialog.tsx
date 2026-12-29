'use client'

import { useState } from 'react'
import { ISSUE_INTEGRATION_TYPE } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { FormFooter } from '@/components/form-footer'

/**
 * インテグレーションの切断確認ダイアログ。
 * 検出データを残す（既定）か、一緒に削除するかを選ばせる（spec-inventory-lifecycle.md §8）
 */
export function DeleteIntegrationDialog({
  open,
  onClose,
  integrationName,
  integrationType,
  isAnthropicKeyless = false,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  integrationName: string
  /** Issue 用の接続ではスキャンで検出したデータがないため、選択肢を出さない */
  integrationType: string
  /** 失効するキーがなく、代わりに Claude Console のルールを止めてもらう */
  isAnthropicKeyless?: boolean
  onConfirm: (deleteAssociatedData: boolean) => void
}) {
  const isIssueIntegration = integrationType === ISSUE_INTEGRATION_TYPE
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
        <p className="text-sm">
          「{integrationName}」の接続を切断しますか？
        </p>

        {isIssueIntegration ? (
          <p className="text-sm text-muted-foreground">
            作成した Issue は GitHub に残りますが、タスクとの紐付けは解除され、接続し直しても元に戻りません。
            GitHub App の秘密鍵の失効を忘れずに行ってください。
          </p>
        ) : isAnthropicKeyless ? (
          <p className="text-sm text-muted-foreground">
            スキャンで検出した Location / Credential は残ります。残った記録は「切断済み連携由来」の
            要対応として表示され、掃除やアーカイブの判断はあとから行えます。
            Claude Console の Workload identity で、seiton 用に作成したルールのアーカイブを忘れずに行ってください。
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            スキャンで検出した Location / Credential と、seiton が預かっていた認証情報の
            インベントリ記録は残ります（seiton への格納を表す Location は解消されます）。
            残った記録は「切断済み連携由来」の要対応として表示され、掃除やアーカイブの
            判断はあとから行えます。連携先サービス側のキーの失効を忘れずに行ってください。
          </p>
        )}

        {/* キーレスの Claude の手順は、機能を公開するときにドキュメントへ書く（spec-anthropic-keyless.md §10） */}
        {!isAnthropicKeyless && (
          <DocsLink slug="integrations/disconnect" label="連携先でのキー失効手順を見る" />
        )}

        {!isIssueIntegration && (
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={deleteAssociatedData}
              onChange={(e) => setDeleteAssociatedData(e.target.checked)}
              className="mt-0.5"
            />
            <span className="text-sm">
              スキャンで検出された Location / Credential も削除する
            </span>
          </label>
        )}

        {deleteAssociatedData && (
          <p className="text-sm text-danger">
            このインテグレーション経由で検出された NHI データと、自動登録された認証情報の
            Credential がすべて削除されます。この操作は取り消せません。
          </p>
        )}
      </div>

      <FormFooter
        onCancel={close}
        onSubmit={confirm}
        submitLabel="切断する"
        busyLabel="切断中..."
        isSubmitting={false}
        variant="danger"
        className="border-t px-5 py-4"
      />
    </Dialog>
  )
}
