'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { apiErrorMessage } from '@/lib/api-error'

export type OnePasswordSyncTarget = {
  id: string
  vaultId: string
  vaultName: string
  itemId: string
  itemTitle: string
  status: 'pending' | 'approved' | 'dismissed'
  firstDetectedAt: string
  lastSeenAt: string | null
  warnings: {
    notFound: boolean
    tagMissing: boolean
  }
}

type OnePasswordSyncTargetsDialogProps = {
  open: boolean
  onClose: () => void
  integrationId: string
  currentSyncTag: string | null
  currentAccountUrl: string | null
  onSaved: () => void
}

/**
 * 1Password の同期対象管理ダイアログ（spec-integration-1password.md §8.2）。
 *
 * タグで発見された「同期候補」の承認・却下、「同期中」アイテムの同期解除、
 * 「却下済み」の再検討と、接続設定（同期タグ・アカウント URL）の編集を行う。
 * 一覧は DB のみを参照する API から取得し、1Password への live 呼び出しは行わない
 * （候補の更新はスキャン実行に相乗りする）。
 */
export function OnePasswordSyncTargetsDialog({
  open,
  onClose,
  integrationId,
  currentSyncTag,
  currentAccountUrl,
  onSaved,
}: OnePasswordSyncTargetsDialogProps) {
  const syncTagId = useId()
  const accountUrlId = useId()

  const [targets, setTargets] = useState<OnePasswordSyncTarget[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  /** 保存後の案内（自動スキャンの開始など） */
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const [isApplying, setIsApplying] = useState(false)
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())
  /** 「同期解除」の確認を表示中の行 ID */
  const [confirmingUnsyncId, setConfirmingUnsyncId] = useState<string | null>(null)

  const [syncTag, setSyncTag] = useState(currentSyncTag ?? '')
  const [accountUrl, setAccountUrl] = useState(currentAccountUrl ?? '')
  const [isSavingConfig, setIsSavingConfig] = useState(false)
  const [configError, setConfigError] = useState<string | null>(null)
  const [configSaved, setConfigSaved] = useState(false)

  // 遅れて解決した古い応答が新しい一覧を上書きしないよう、最新のリクエストだけを採用する
  const loadSeqRef = useRef(0)
  const loadTargets = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setLoadError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/onepassword/sync-targets`)
      if (seq !== loadSeqRef.current) return
      if (!res.ok) {
        setLoadError('同期対象の取得に失敗しました')
        return
      }
      const data = (await res.json()) as { syncTargets: OnePasswordSyncTarget[] }
      if (seq !== loadSeqRef.current) return
      setTargets(data.syncTargets)
    } catch {
      if (seq === loadSeqRef.current) {
        setLoadError('同期対象の取得に失敗しました')
      }
    }
  }, [integrationId])

  // 開くたびに一覧と設定を現在の値へ戻す（編集途中の内容を持ち越さない）。
  // NOTE: 依存は open の遷移のみ。保存後の router.refresh() で props が変わっても
  // 開いているダイアログの状態（成功メッセージ・編集内容）をリセットしない
  const [prevOpen, setPrevOpen] = useState(false)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setTargets(null)
      setCheckedIds(new Set())
      setActionError(null)
      setConfirmingUnsyncId(null)
      setSyncTag(currentSyncTag ?? '')
      setAccountUrl(currentAccountUrl ?? '')
      setConfigError(null)
      setConfigSaved(false)
    }
  }
  useEffect(() => {
    if (open) {
      void loadTargets()
    }
  }, [open, loadTargets])

  async function applyUpdates(updates: { id: string; status: OnePasswordSyncTarget['status'] }[]) {
    if (updates.length === 0) return
    setIsApplying(true)
    setActionError(null)
    setActionNotice(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/onepassword/sync-targets`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates }),
      })
      if (!res.ok) {
        setActionError(await apiErrorMessage(res, '更新に失敗しました'))
        return
      }
      const data = (await res.json()) as { scanQueued?: boolean }
      if (data.scanQueued) {
        setActionNotice('変更を保存し、スキャンを開始しました。反映まで少しお待ちください')
      } else if (updates.some((u) => u.status === 'approved' || u.status === 'dismissed')) {
        setActionNotice('変更を保存しました。インベントリへの反映は次のスキャンの完了後になります')
      }
      setCheckedIds(new Set())
      setConfirmingUnsyncId(null)
      await loadTargets()
      onSaved()
    } catch {
      setActionError('更新に失敗しました')
    } finally {
      setIsApplying(false)
    }
  }

  async function deleteTarget(targetId: string) {
    setIsApplying(true)
    setActionError(null)
    try {
      const res = await fetch(
        `/api/integrations/${integrationId}/onepassword/sync-targets/${targetId}`,
        { method: 'DELETE' },
      )
      if (!res.ok) {
        setActionError(await apiErrorMessage(res, '削除に失敗しました'))
        return
      }
      await loadTargets()
      onSaved()
    } catch {
      setActionError('削除に失敗しました')
    } finally {
      setIsApplying(false)
    }
  }

  async function handleConfigSubmit(e: React.FormEvent) {
    e.preventDefault()
    setIsSavingConfig(true)
    setConfigError(null)
    setConfigSaved(false)
    try {
      const res = await fetch(`/api/integrations/${integrationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: {
            onepasswordSyncTag: syncTag.trim(),
            onepasswordAccountUrl: accountUrl.trim(),
          },
        }),
      })
      if (!res.ok) {
        setConfigError(await apiErrorMessage(res, '保存に失敗しました'))
        return
      }
      setConfigSaved(true)
      onSaved()
    } catch {
      setConfigError('保存に失敗しました')
    } finally {
      setIsSavingConfig(false)
    }
  }

  function toggleChecked(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const pending = (targets ?? []).filter((t) => t.status === 'pending')
  const approved = (targets ?? []).filter((t) => t.status === 'approved')
  const dismissed = (targets ?? []).filter((t) => t.status === 'dismissed')
  const checkedPendingIds = pending.filter((t) => checkedIds.has(t.id)).map((t) => t.id)

  // 行削除は「1Password 側で消えた（未検出）」「タグが外れた」行に限る。
  // 同期タグが付いたままの行を削除すると、行 = 却下の記憶ごと消えるため
  // 次回スキャンで候補として再検出されてしまう
  const isDeletable = (target: OnePasswordSyncTarget) =>
    target.warnings.notFound || target.warnings.tagMissing

  return (
    <Dialog open={open} onClose={onClose} title="同期対象を管理" className="max-w-2xl p-0">
      <div className="p-5 space-y-6 max-h-[70vh] overflow-y-auto">
        <DocsLink slug="integrations/1password" label="同期の仕組みとセットアップ手順を見る" />

        {/* 接続設定 */}
        <form onSubmit={handleConfigSubmit} className="space-y-3 border rounded-md p-4">
          <h4 className="text-xs font-semibold text-gray-700">接続設定</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={syncTagId} className="block text-xs font-medium text-gray-600 mb-1">
                同期タグ
              </label>
              <input
                id={syncTagId}
                type="text"
                value={syncTag}
                onChange={(e) => setSyncTag(e.target.value)}
                placeholder="seiton"
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
              />
              <p className="text-xs text-gray-400 mt-0.5">
                変更後は新しいタグの付いたアイテムのみが候補として検出されます
              </p>
            </div>
            <div>
              <label htmlFor={accountUrlId} className="block text-xs font-medium text-gray-600 mb-1">
                アカウント URL
              </label>
              <input
                id={accountUrlId}
                type="text"
                value={accountUrl}
                onChange={(e) => setAccountUrl(e.target.value)}
                placeholder="https://my.1password.com"
                className="w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700 font-mono"
              />
            </div>
          </div>
          {configError && <p className="text-xs text-red-600">{configError}</p>}
          {configSaved && <p className="text-xs text-green-600">接続設定を保存しました</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingConfig}
              className="px-4 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
            >
              {isSavingConfig ? '保存中...' : '接続設定を保存'}
            </button>
          </div>
        </form>

        {loadError && <p className="text-xs text-red-600">{loadError}</p>}
        {actionError && <p className="text-xs text-red-600">{actionError}</p>}
        {actionNotice && <p className="text-xs text-green-600">{actionNotice}</p>}
        {!targets && !loadError && <p className="text-xs text-gray-500">読み込み中...</p>}

        {targets && (
          <>
            {/* 同期候補 */}
            <section className="space-y-2">
              <h4 className="text-xs font-semibold text-gray-700">
                同期候補{pending.length > 0 && `（${pending.length} 件）`}
              </h4>
              {pending.length === 0 ? (
                <p className="text-xs text-gray-500">
                  同期候補はありません。1Password 側で対象アイテムに同期タグ
                  {currentSyncTag ? `「${currentSyncTag}」` : '（seiton）'}
                  を付け、スキャンを実行すると候補が表示されます。
                </p>
              ) : (
                <>
                  <ul className="space-y-1">
                    {pending.map((target) => (
                      <li key={target.id} className="flex items-center gap-2 text-sm border rounded-md px-3 py-2">
                        <input
                          type="checkbox"
                          checked={checkedIds.has(target.id)}
                          onChange={() => toggleChecked(target.id)}
                          aria-label={`${target.itemTitle} を選択`}
                          className="rounded border-gray-300"
                        />
                        <TargetLabel target={target} />
                        {isDeletable(target) && (
                          <button
                            onClick={() => deleteTarget(target.id)}
                            disabled={isApplying}
                            className="ml-auto px-3 py-1 text-xs whitespace-nowrap rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                          >
                            削除
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      onClick={() =>
                        applyUpdates(checkedPendingIds.map((id) => ({ id, status: 'dismissed' as const })))
                      }
                      disabled={isApplying || checkedPendingIds.length === 0}
                      className="px-3 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
                    >
                      却下
                    </button>
                    <button
                      onClick={() =>
                        applyUpdates(checkedPendingIds.map((id) => ({ id, status: 'approved' as const })))
                      }
                      disabled={isApplying || checkedPendingIds.length === 0}
                      className="px-3 py-1.5 text-xs rounded-md border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition-colors"
                    >
                      承認
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* 同期中 */}
            <section className="space-y-2">
              <h4 className="text-xs font-semibold text-gray-700">
                同期中{approved.length > 0 && `（${approved.length} 件）`}
              </h4>
              {approved.length === 0 ? (
                <p className="text-xs text-gray-500">
                  同期中のアイテムはありません。同期候補を承認すると、次回のスキャンから
                  Location として同期されます。
                </p>
              ) : (
                <ul className="space-y-1">
                  {approved.map((target) => (
                    <li key={target.id} className="text-sm border rounded-md px-3 py-2 space-y-2">
                      <div className="flex items-center gap-2">
                        <TargetLabel target={target} />
                        <button
                          onClick={() => setConfirmingUnsyncId(target.id)}
                          disabled={isApplying}
                          className="ml-auto px-3 py-1 text-xs whitespace-nowrap rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                        >
                          同期解除
                        </button>
                      </div>
                      {confirmingUnsyncId === target.id && (
                        <div className="text-xs bg-amber-50 border border-amber-200 rounded-md p-2 space-y-2">
                          <p className="text-amber-700">
                            同期を解除するとスキャンが実行され、このアイテムの Location は削除済みになります
                          </p>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              onClick={() => setConfirmingUnsyncId(null)}
                              className="px-3 py-1 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                            >
                              キャンセル
                            </button>
                            <button
                              onClick={() => applyUpdates([{ id: target.id, status: 'dismissed' }])}
                              disabled={isApplying}
                              className="px-3 py-1 text-xs rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                            >
                              解除する
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 却下済み */}
            {dismissed.length > 0 && (
              <section className="space-y-2">
                <h4 className="text-xs font-semibold text-gray-700">却下済み（{dismissed.length} 件）</h4>
                <p className="text-xs text-gray-400">
                  同期タグが付いたままの行は削除できません（削除すると次回のスキャンで候補として再検出されるため）
                </p>
                <ul className="space-y-1">
                  {dismissed.map((target) => (
                    <li key={target.id} className="flex items-center gap-2 text-sm border rounded-md px-3 py-2">
                      <TargetLabel target={target} />
                      <button
                        onClick={() => applyUpdates([{ id: target.id, status: 'pending' }])}
                        disabled={isApplying}
                        className="ml-auto px-3 py-1 text-xs whitespace-nowrap rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
                      >
                        再検討
                      </button>
                      {isDeletable(target) && (
                        <button
                          onClick={() => deleteTarget(target.id)}
                          disabled={isApplying}
                          className="px-3 py-1 text-xs whitespace-nowrap rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                        >
                          削除
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
        <button
          onClick={onClose}
          className="px-4 py-1.5 text-xs rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          閉じる
        </button>
      </div>
    </Dialog>
  )
}

function TargetLabel({ target }: { target: OnePasswordSyncTarget }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
      <span className="text-xs text-gray-400">{target.vaultName}</span>
      <span className="text-sm text-gray-700 break-words">{target.itemTitle}</span>
      {target.warnings.notFound && (
        <span className="px-1.5 py-0.5 text-xs rounded bg-gray-100 text-gray-500">未検出</span>
      )}
      {target.status === 'approved' && target.warnings.tagMissing && (
        <span className="px-1.5 py-0.5 text-xs rounded bg-amber-50 text-amber-700 border border-amber-200">
          タグが外れています
        </span>
      )}
    </span>
  )
}
