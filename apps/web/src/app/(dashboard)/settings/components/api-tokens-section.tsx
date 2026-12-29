'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { usePermission } from '@/components/auth/permission-provider'
import type { ApiTokenInput } from '@/components/api-token-fields'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DocsLink } from '@/components/docs-link'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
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
    <Section
      title="API トークン"
      data-testid="api-tokens-section"
      actions={
        <Button size="sm" icon={<Plus />} onClick={() => setShowCreate(true)}>
          トークンを発行
        </Button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <DocsLink slug="settings/api-tokens" label="API トークンの使い方を見る" />
        {role === 'admin' && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            組織内のすべてのトークンを表示
          </label>
        )}
      </div>

      {loadError && <LoadError message={loadError} onRetry={() => void load()} className="py-4" />}
      {loaded?.all === showAll ? (
        <ApiTokenList tokens={loaded.tokens} showOwner={showAll} onRevoke={setRevokeTarget} />
      ) : (
        !loadError && <LoadingIndicator className="py-4" />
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
        <p className="mb-4 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{revokeTarget?.name}</span>{' '}
          を使っている CLI やスクリプトは、すぐに接続できなくなります。この操作は取り消せません。
        </p>
      </ConfirmDialog>
    </Section>
  )
}
