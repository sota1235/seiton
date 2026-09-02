'use client'

import { createContext, useContext } from 'react'
import { useIntegrationScan } from '../../components/use-integration-scan'

type IntegrationScanState = ReturnType<typeof useIntegrationScan>

const IntegrationScanContext = createContext<IntegrationScanState | null>(null)

/**
 * 詳細ページ全体でスキャンの進行状態を共有する。
 * スキャン実行はヘッダー、切断は概要タブにあり別コンポーネントだが、
 * スキャン中の切断（worker が書き込み中の接続を消す）を防ぐには状態を共有する必要がある
 */
export function IntegrationScanProvider({
  integrationId,
  updatedAt,
  lastScannedAt,
  children,
}: {
  integrationId: string
  updatedAt: string
  lastScannedAt: string | null
  children: React.ReactNode
}) {
  const scan = useIntegrationScan({ integrationId, updatedAt, lastScannedAt })
  return (
    <IntegrationScanContext.Provider value={scan}>{children}</IntegrationScanContext.Provider>
  )
}

export function useIntegrationScanContext(): IntegrationScanState {
  const value = useContext(IntegrationScanContext)
  if (!value) {
    throw new Error('useIntegrationScanContext は IntegrationScanProvider の配下で使うこと')
  }
  return value
}
