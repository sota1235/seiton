'use client'

import { Plus, X } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { ServiceIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { List, ListRow } from '@/components/ui/list'
import { Section, SectionCount } from '@/components/ui/section'
import { ManagedBadge } from '@/components/managed-badge'

export type LinkedLocation = {
  id: string
  /** 任意の表示名。未設定なら識別子を名前の代わりに出す */
  name: string | null
  identifier: string
  serviceName: string
  path: string
  lastSeenAt: string
  /** seiton の管理 Location（インテグレーション接続中はリンク解除不可） */
  isManaged?: boolean
  /** アーカイブ済みの Location（リンクは保持されるが、設置先としては現役でない） */
  archivedAt?: string | null
}

export type LinkedLocationsSectionProps = {
  locations: LinkedLocation[]
  onAddLocation?: () => void
  onUnlink?: (locationId: string) => void
}

export function LinkedLocationsSection({ locations, onAddLocation, onUnlink }: LinkedLocationsSectionProps) {
  return (
    <Section
      data-testid="linked-locations-section"
      title={
        <>
          紐付けされた Location
          {locations.length > 0 && <SectionCount count={locations.length} />}
        </>
      }
      actions={
        onAddLocation && (
          <Button size="sm" icon={<Plus />} onClick={onAddLocation}>
            Location を追加
          </Button>
        )
      }
    >
      {locations.length === 0 ? (
        <p className="text-sm text-muted-foreground">紐付けされた Location はありません。</p>
      ) : (
        <List inSection>
          {locations.map((loc) => (
            <ListRow
              key={loc.id}
              href={`/inventory/${loc.id}`}
              icon={<ServiceIcon serviceName={loc.serviceName} className="h-5 w-5 shrink-0" />}
              title={loc.name ?? loc.identifier}
              badge={
                (loc.isManaged || loc.archivedAt) && (
                  <>
                    {loc.isManaged && <ManagedBadge />}
                    {loc.archivedAt && <Badge>アーカイブ済み</Badge>}
                  </>
                )
              }
              description={
                <span className="whitespace-normal [overflow-wrap:anywhere]">
                  {loc.path ? `${loc.serviceName} / ${loc.path}` : loc.serviceName}
                  {loc.name && <span className="ml-2">{loc.identifier}</span>}
                </span>
              }
              meta={`最終スキャン: ${formatDate(loc.lastSeenAt)}`}
              actions={
                onUnlink && (
                  <IconButton
                    label="紐付けを解除"
                    icon={<X />}
                    onClick={() => onUnlink(loc.id)}
                    disabled={loc.isManaged}
                    title={
                      loc.isManaged
                        ? 'インテグレーション接続中は解除できません。切断は インテグレーション管理 から行えます'
                        : '紐付けを解除'
                    }
                  />
                )
              }
            />
          ))}
        </List>
      )}
    </Section>
  )
}
