'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import type { ApiTokenInput } from '@/components/api-token-fields'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadingIndicator } from '@/components/loading-indicator'
import { apiErrorMessage } from '@/lib/api-error'
import { ApiTokenList, type ApiTokenItem } from './api-token-list'
import { CreateApiTokenDialog, type CreateApiTokenResult } from './create-api-token-dialog'

const API_BASE = '/api/settings/api-tokens'
const LOAD_ERROR = 'API トークンの取得に失敗しました。'
const CREATE_ERROR = 'API トークンの発行に失敗しました。'
const REVOKE_ERROR = 'API トークンの失効に失敗しました。'

export function ApiTokensSection() {
  const { role } = usePermission()
  const [showAll, setShowAll] = useState(false)
  // 「すべて表示」の切り替え中に古い応答を表示しないよう、どちらの一覧かも一緒に持つ
  const [loaded, setLoaded] = useState<{ all: boolean; tokens: ApiTokenItem[] } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<ApiTokenItem | null>(null)
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState(false)

  // 発行・失効後の再取得と表示切り替えが重なっても、最後に始めた取得の結果だけを使う
  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current
    try {
      const res = await fetch(showAll ? `${API_BASE}?all=true` : API_BASE)
      if (!res.ok) throw new Error(await apiErrorMessage(res, LOAD_ERROR))
      const data = (await res.json()) as { tokens: ApiTokenItem[] }
      if (loadId !== latestLoad.current) return
      setLoaded({ all: showAll, tokens: data.tokens })
      setLoadError(null)
    } catch (err) {
      if (loadId !== latestLoad.current) return
      console.error(err)
      setLoadError(LOAD_ERROR)
    }
  }, [showAll])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreate(input: ApiTokenInput): Promise<CreateApiTokenResult> {
    try {
      const res = await fetch(API_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      if (!res.ok) return { ok: false, error: await apiErrorMessage(res, CREATE_ERROR) }
      const data = (await res.json()) as { value: string }
      void load()
      return { ok: true, value: data.value }
    } catch (err) {
      console.error(err)
      return { ok: false, error: CREATE_ERROR }
    }
  }

  function closeRevoke() {
    setRevokeTarget(null)
    setRevokeError(null)
  }

  async function handleRevoke() {
    if (!revokeTarget) return
    setRevoking(true)
    setRevokeError(null)
    try {
      const res = await fetch(`${API_BASE}/${revokeTarget.id}`, { method: 'DELETE' })
      if (!res.ok) {
        setRevokeError(await apiErrorMessage(res, REVOKE_ERROR))
        return
      }
      closeRevoke()
      await load()
    } catch (err) {
      console.error(err)
      setRevokeError(REVOKE_ERROR)
    } finally {
      setRevoking(false)
    }
  }

  return (
    <section className="mb-8" data-testid="api-tokens-section">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-sm font-semibold text-gray-700">API トークン</h3>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-1 text-xs px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          トークンを発行
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <DocsLink slug="settings/api-tokens" label="API トークンの使い方を見る" />
        {role === 'admin' && (
          <label className="flex items-center gap-1.5 text-xs text-gray-600">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            組織内のすべてのトークンを表示
          </label>
        )}
      </div>

      {loadError && <ErrorBanner message={loadError} className="mb-3" />}
      {loaded?.all === showAll ? (
        <ApiTokenList tokens={loaded.tokens} showOwner={showAll} onRevoke={setRevokeTarget} />
      ) : (
        !loadError && <LoadingIndicator />
      )}

      <CreateApiTokenDialog open={showCreate} onClose={() => setShowCreate(false)} onCreate={handleCreate} />
      <ConfirmDialog
        open={revokeTarget !== null}
        title="API トークンを失効しますか？"
        error={revokeError}
        confirmLabel="失効する"
        busyLabel="失効中..."
        isBusy={revoking}
        onConfirm={handleRevoke}
        onCancel={closeRevoke}
      >
        <p className="text-sm text-gray-600 mb-4">
          <span className="font-medium text-gray-900">{revokeTarget?.name}</span>{' '}
          を使っている CLI やスクリプトは、すぐに接続できなくなります。この操作は取り消せません。
        </p>
      </ConfirmDialog>
    </section>
  )
}
