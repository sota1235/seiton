'use client'

import { useParams } from 'next/navigation'
import { AuditHistoryPage } from '../../../components/audit-history-page'

export default function CredentialHistoryPage() {
  const { credentialId } = useParams<{ credentialId: string }>()
  return (
    <AuditHistoryPage
      apiPath={`/api/inventory/credentials/${credentialId}/history`}
      backHref={`/inventory/credentials/${credentialId}`}
      backLabel="Credential 詳細に戻る"
    />
  )
}
