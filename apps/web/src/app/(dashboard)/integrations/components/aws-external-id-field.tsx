'use client'

import { useId } from 'react'

/**
 * AWS の外部 ID（sts:ExternalId）を表示する読み取り専用の項目。
 *
 * 外部 ID は組織ごとに固定で、利用者が IAM ロールの信頼ポリシーに書き写す値。
 * 入力項目ではない（入力で差し替えられると confused deputy 対策にならない）ため、
 * サーバがセッションの組織から導出した値を表示するだけにする。
 */
export function AWSExternalIdField({ externalId }: { externalId: string }) {
  // 複数インスタンスが同時に存在しうるため、id はインスタンス固有にする
  const inputId = useId()

  return (
    <div>
      <label htmlFor={inputId} className="block text-xs font-medium text-gray-600 mb-1">
        外部 ID
      </label>
      <input
        id={inputId}
        readOnly
        type="text"
        value={externalId}
        // クリックで全選択し、そのままコピーできるようにする
        onFocus={(e) => e.currentTarget.select()}
        className="w-full text-sm border rounded-md px-3 py-1.5 bg-gray-50 text-gray-700 font-mono"
      />
      <p className="text-xs text-gray-400 mt-0.5">
        IAM ロールの信頼ポリシーで、この値を sts:ExternalId の条件に指定してください。条件のないロールはスキャンできません
      </p>
    </div>
  )
}
