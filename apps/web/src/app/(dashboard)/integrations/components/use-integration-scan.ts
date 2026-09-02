'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

/** ジョブのリトライ分を含めても終わっているはずの時間。これを過ぎたら完了待ちを打ち切る */
const SCAN_COMPLETION_TIMEOUT_MS = 30 * 60 * 1000
const SCAN_POLL_INTERVAL_MS = 3000

/**
 * 手動スキャンの開始と完了待ち。
 *
 * スキャンは worker が非同期に実行するため、開始時点のインテグレーション状態を
 * スナップショットしておき、完了（integrations.updatedAt の変化）を一覧 API の
 * ポーリングで検知する。成功時は lastScannedAt も更新されるため、変わっていなければ
 * 失敗と判定して lastError を表示する。
 *
 * 一覧の行と詳細ページのヘッダーの両方から使う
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
  const [isScanning, setIsScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const scanSnapshotRef = useRef<{
    updatedAtMs: number
    lastScannedAtMs: number | null
    startedAtMs: number
  } | null>(null)

  async function startScan() {
    setIsScanning(true)
    setScanError(null)
    const res = await fetch(`/api/integrations/${integrationId}/scan`, { method: 'POST' })
    if (res.status === 202) {
      scanSnapshotRef.current = {
        updatedAtMs: new Date(updatedAt).getTime(),
        lastScannedAtMs: lastScannedAt ? new Date(lastScannedAt).getTime() : null,
        startedAtMs: Date.now(),
      }
    } else {
      const data = await res.json() as { error?: string }
      setScanError(data.error ?? 'スキャンの開始に失敗しました')
      setIsScanning(false)
    }
    router.refresh()
  }

  async function checkScanCompletion() {
    const snapshot = scanSnapshotRef.current
    if (!snapshot) return
    if (Date.now() - snapshot.startedAtMs > SCAN_COMPLETION_TIMEOUT_MS) {
      scanSnapshotRef.current = null
      setIsScanning(false)
      setScanError('スキャンの完了を確認できませんでした。ページを再読み込みしてください')
      return
    }
    const res = await fetch('/api/integrations')
    if (!res.ok) return
    const data = await res.json() as {
      integrations: Array<{
        id: string
        updatedAt: string
        lastScannedAt: string | null
        lastError: string | null
      }>
    }
    const current = data.integrations.find((item) => item.id === integrationId)
    if (!current) return
    if (new Date(current.updatedAt).getTime() === snapshot.updatedAtMs) return
    scanSnapshotRef.current = null
    setIsScanning(false)
    const scannedAtMs = current.lastScannedAt ? new Date(current.lastScannedAt).getTime() : null
    if (scannedAtMs === snapshot.lastScannedAtMs) {
      setScanError(current.lastError ?? 'スキャンに失敗しました')
    }
    router.refresh()
  }

  // スキャン進行中は完了をポーリングで監視する
  useEffect(() => {
    if (!isScanning || !scanSnapshotRef.current) return
    const timer = setInterval(() => {
      void checkScanCompletion()
    }, SCAN_POLL_INTERVAL_MS)
    return () => clearInterval(timer)
    // checkScanCompletion は毎レンダー再生成されるため依存に含めない（isScanning の変化でのみ張り替える）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScanning])

  return { isScanning, scanError, startScan }
}
