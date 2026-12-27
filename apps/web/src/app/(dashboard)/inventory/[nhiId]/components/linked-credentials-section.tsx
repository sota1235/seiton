'use client'

import { Plus } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { List, ListRow } from '@/components/ui/list'
import { Section, SectionCount } from '@/components/ui/section'
import { CredentialStatusBadges } from '../../components/credential-status-badges'
import { sensitivityLabel } from '@/lib/constants'

export type LinkedCredential = {
  id: string
  name: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  sensitivityLevel: string
  status: string
  issuerStatus: string | null
  issuerMissingSince: string | null
  plannedAction: string | null
}

export type LinkedCredentialsSectionProps = {
  credentials: LinkedCredential[]
  /** 紐付けがないときに、登録ダイアログを開く。アーカイブ済みの Location では渡さない */
  onRegister?: () => void
}

/** Location に紐付いている Credential の一覧 */
export function LinkedCredentialsSection({ credentials, onRegister }: LinkedCredentialsSectionProps) {
  return (
    <Section
      title={
        <>
          紐付けされた Credential
          {credentials.length > 1 && <SectionCount count={credentials.length} />}
        </>
      }
      actions={
        credentials.length === 0 &&
        onRegister && (
          <Button size="sm" variant="primary" icon={<Plus />} onClick={onRegister}>
            Credential を登録する
          </Button>
        )
      }
    >
      {credentials.length === 0 ? (
        <p className="text-sm text-muted-foreground">まだ Credential が紐付けられていません。</p>
      ) : (
        <List inSection>
          {credentials.map((credential) => {
            const typeLabel = `${credential.serviceName} / ${credential.keyTypeName}`
            return (
              <ListRow
                key={credential.id}
                href={`/inventory/credentials/${credential.id}`}
                icon={<ServiceIcon serviceName={credential.serviceName} className="h-5 w-5 shrink-0" />}
                title={credential.name ?? typeLabel}
                badge={<CredentialStatusBadges credential={credential} />}
                meta={`機密レベル: ${sensitivityLabel(credential.sensitivityLevel)}`}
                description={
                  <>
                    {credential.name && typeLabel}
                    {credential.name && credential.identifierHint && ' / '}
                    {credential.identifierHint && <span className="font-mono">••••{credential.identifierHint}</span>}
                  </>
                }
              />
            )
          })}
        </List>
      )}
    </Section>
  )
}
