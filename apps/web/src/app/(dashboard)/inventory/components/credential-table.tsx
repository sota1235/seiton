'use client'

import { deriveCredentialDisplayStatus } from '@seiton/shared'
import { formatDate } from '@/lib/utils'
import { EmptyState } from '@/components/empty-state'
import { ServiceIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { RowLink, Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table'

export type CredentialItem = {
  id: string
  service: { id: string; name: string; iconUrl?: string | null }
  keyType: { id: string; name: string }
  /** 一覧で見分けるための任意の表示名。未設定なら null */
  name?: string | null
  purpose: string | null
  ownerTeamName: string | null
  ownerTeamId: string | null
  sensitivityLevel: string
  lastRotatedAt: string | null
  rotationPeriodDays: number | null
  status: string
  issuerStatus?: string | null
  issuerMissingSince?: string | null
  plannedAction?: string | null
  locationCount: number
  createdAt: string
}

/** 通常の稼働中以外（アーカイブ・失効・消失・廃止予定）のときだけ表示ステータスのバッジを出す */
function DisplayStatusBadge({ item }: { item: CredentialItem }) {
  const display = deriveCredentialDisplayStatus({
    status: item.status,
    issuerStatus: item.issuerStatus ?? null,
    issuerMissingSince: item.issuerMissingSince ?? null,
    plannedAction: item.plannedAction ?? null,
  })
  if (display.key === 'active') return null
  return (
    <Badge tone={display.key === 'archived' ? 'neutral' : 'warning'}>{display.label}</Badge>
  )
}

export type CredentialTableProps = {
  items: CredentialItem[]
}

export function CredentialTable({ items }: CredentialTableProps) {
  if (items.length === 0) {
    return <EmptyState message="Credential が見つかりませんでした。" />
  }

  return (
    <Table>
      <TableHead>
        <Th>名前</Th>
        <Th>サービス</Th>
        <Th>キータイプ</Th>
        <Th>設置場所</Th>
        <Th>オーナーチーム</Th>
        <Th>最終ローテーション</Th>
      </TableHead>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id}>
            <Td>
              {/* リンクとバッジで縦位置が揃うよう flex で中央揃えにする */}
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <RowLink href={`/inventory/credentials/${item.id}`}>
                  {item.name ?? <span className="font-normal text-muted-foreground">名前未設定</span>}
                </RowLink>
                <DisplayStatusBadge item={item} />
              </span>
            </Td>
            <Td>
              <span className="inline-flex items-center gap-1.5">
                <ServiceIcon serviceName={item.service.name} />
                {item.service.name}
              </span>
            </Td>
            <Td>{item.keyType.name}</Td>
            <Td className="whitespace-nowrap">
              {item.locationCount === 0 && item.status !== 'archived' ? (
                <Badge tone="warning">未紐付け</Badge>
              ) : (
                `${item.locationCount} 箇所`
              )}
            </Td>
            <Td>{item.ownerTeamName ?? '—'}</Td>
            <Td className="whitespace-nowrap">{item.lastRotatedAt ? formatDate(item.lastRotatedAt) : '—'}</Td>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
