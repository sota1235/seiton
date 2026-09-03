'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { resolveScanCompletion, type ScanPollTarget, type ScanSnapshot } from './scan-completion'

const SCAN_POLL_INTERVAL_MS = 3000

/**
 * 手動スキャンの開始と完了待ち。
 *
 * スキャンは worker が非同期に実行するため、開始時点のインテグレーション状態を
 * スナップショットしておき、完了（integrations.updatedAt の変化）を一覧 API の
 * ポーリングで検知する（判定は resolveScanCompletion）。
 *
 * スナップショットは state に持つ。ref に持つと、開始直後の再レンダーで走る
 * ポーリング用 effect がまだ null のスナップショットを見て何もせず終わり、
 * 以後再実行されない（完了を検知できずボタンが「スキャン中...」のままになる）
 */
export function useIntegrationScan({
  integrationId,
  updatedAt,
  lastScannedAt,
}: {
  integrationId: string
  updatedAt: string
  lastScannedAt: string | null
}) {
  const router = useRouter()
  const [isStarting, setIsStarting] = useState(false)
  const [snapshot, setSnapshot] = useState<ScanSnapshot | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)

  const isScanning = isStarting || snapshot !== null

  async function startScan() {
    setIsStarting(true)
    setScanError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/scan`, { method: 'POST' })
      if (res.status === 202) {
        setSnapshot({
          updatedAtMs: new Date(updatedAt).getTime(),
          lastScannedAtMs: lastScannedAt ? new Date(lastScannedAt).getTime() : null,
          startedAtMs: Date.now(),
        })
        router.refresh()
      } else {
        const data = await res.json().catch(() => ({})) as { error?: string }
        setScanError(data.error ?? 'スキャンの開始に失敗しました')
      }
    } catch {
      setScanError('スキャンの開始に失敗しました。ネットワーク接続を確認してください')
    } finally {
      setIsStarting(false)
    }
  }

  // スキャン進行中は完了をポーリングで監視する
  useEffect(() => {
    if (!snapshot) return
    let cancelled = false

    async function poll() {
      let current: ScanPollTarget | undefined
      try {
        const res = await fetch('/api/integrations')
        if (!res.ok) return
        const data = await res.json() as { integrations: Array<ScanPollTarget & { id: string }> }
        current = data.integrations.find((item) => item.id === integrationId)
      } catch {
        // 一時的な通信エラーは次の周期で再試行する（タイムアウトは次回の判定で効く）
        return
      }
      if (cancelled || !snapshot) return
      const result = resolveScanCompletion(snapshot, current, Date.now())
      if (result.state === 'pending') return
      setSnapshot(null)
      if (result.state !== 'success') setScanError(result.message)
      router.refresh()
    }

    const timer = setInterval(() => { void poll() }, SCAN_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [snapshot, integrationId, router])

  return { isScanning, scanError, startScan }
}
