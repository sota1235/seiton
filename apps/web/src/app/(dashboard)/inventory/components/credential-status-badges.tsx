import { deriveCredentialDisplayStatus, type CredentialDisplayStatusKey } from '@seiton/shared'
import { Badge, type BadgeTone } from '@/components/ui/badge'

const STATUS_TONES: Record<Exclude<CredentialDisplayStatusKey, 'active'>, BadgeTone> = {
  archived: 'neutral',
  issuer_dead: 'danger',
  issuer_missing: 'warning',
  planned_revoke: 'warning',
}

export type CredentialStatusBadgesProps = {
  credential: {
    status: string
    issuerStatus?: string | null
    issuerMissingSince?: string | null
    plannedAction?: string | null
  }
}

/** Credential の状態のバッジ。該当する状態をすべて並べ、稼働中のときは何も出さない */
export function CredentialStatusBadges({ credential }: CredentialStatusBadgesProps) {
  const display = deriveCredentialDisplayStatus({
    status: credential.status,
    issuerStatus: credential.issuerStatus ?? null,
    issuerMissingSince: credential.issuerMissingSince ?? null,
    plannedAction: credential.plannedAction ?? null,
  })
  return (
    <>
      {[display, ...display.badges].map(
        ({ key, label }) =>
          key !== 'active' && (
            <Badge key={key} tone={STATUS_TONES[key]}>
              {label}
            </Badge>
          ),
      )}
    </>
  )
}
