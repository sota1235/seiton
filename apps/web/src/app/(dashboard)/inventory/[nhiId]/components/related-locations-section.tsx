'use client'

import { ServiceIcon } from '@/components/icons'
import { List, ListRow } from '@/components/ui/list'
import { Section, SectionCount } from '@/components/ui/section'
import { formatDate } from '@/lib/utils'

export type RelatedLocation = {
  id: string
  /** 任意の表示名。未設定なら識別子を名前の代わりに出す */
  name: string | null
  identifier: string
  serviceName: string
  path: string
  lastSeenAt: string
}

export type RelatedLocationsSectionProps = {
  locations: RelatedLocation[]
}

/** ほかの設置先がないときは何も出さない */
export function RelatedLocationsSection({ locations }: RelatedLocationsSectionProps) {
  if (locations.length === 0) return null

  return (
    <Section
      title={
        <>
          同一 Credential の他の Location
          <SectionCount count={locations.length} />
        </>
      }
    >
      <List inSection>
        {locations.map((loc) => (
          <ListRow
            key={loc.id}
            href={`/inventory/${loc.id}`}
            icon={<ServiceIcon serviceName={loc.serviceName} className="h-5 w-5 shrink-0" />}
            title={loc.name ?? loc.identifier}
            description={
                <span className="whitespace-normal [overflow-wrap:anywhere]">
                  {loc.path ? `${loc.serviceName} / ${loc.path}` : loc.serviceName}
                  {loc.name && <span className="ml-2">{loc.identifier}</span>}
                </span>
              }
            meta={`最終スキャン: ${formatDate(loc.lastSeenAt)}`}
          />
        ))}
      </List>
    </Section>
  )
}
