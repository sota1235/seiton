'use client'

import { useParams } from 'next/navigation'
import { AuditHistoryPage } from '../../components/audit-history-page'

export default function LocationHistoryPage() {
  const { nhiId } = useParams<{ nhiId: string }>()
  return (
    <AuditHistoryPage
      apiPath={`/api/inventory/${nhiId}/history`}
      backHref={`/inventory/${nhiId}`}
      backLabel="Location 詳細に戻る"
    />
  )
}
