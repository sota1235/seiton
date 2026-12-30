'use client'

import { EmptyState } from '@/components/empty-state'
import { ServiceIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { RowLink, Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table'
import { formatDate } from '@/lib/utils'

export type LocationItem = {
  id: string
  /** 任意の表示名。未設定なら識別子を名前の代わりに出す */
  name: string | null
  identifier: string
  service: { id: string; name: string }
  type: { id: string; name: string }
  path: string
  integrationName: string | null
  isLinked: boolean
  /** 紐付いている Credential の代表 1 件の名前。稼働中のものを優先する（名前がなければサービスとキータイプ） */
  credentialName: string | null
  credentialCount: number
  /** アーカイブ済みの場合の時刻（null = 稼働中） */
  archivedAt?: string | null
  lastSeenAt: string
  firstDetectedAt: string
}

export type LocationTableProps = {
  items: LocationItem[]
}

export function LocationTable({ items }: LocationTableProps) {
  if (items.length === 0) {
    return <EmptyState message="Location が見つかりませんでした。" />
  }

  return (
    <Table className="min-w-[900px]">
      <TableHead>
        <Th>名前</Th>
        <Th>Credential</Th>
        <Th>サービス</Th>
        <Th>タイプ</Th>
        <Th>パス</Th>
        <Th>最終スキャン</Th>
      </TableHead>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id}>
            <Td>
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <RowLink href={`/inventory/${item.id}`}>{item.name ?? item.identifier}</RowLink>
                {item.archivedAt && <Badge>アーカイブ済み</Badge>}
              </span>
              {item.name && <span className="block text-xs [overflow-wrap:anywhere]">{item.identifier}</span>}
            </Td>
            <Td>
              <LinkedCredential item={item} />
            </Td>
            <Td className="whitespace-nowrap">
              <span className="flex items-center gap-1.5">
                <ServiceIcon serviceName={item.service.name} />
                {item.service.name}
              </span>
              {item.integrationName && <span className="block text-xs">{item.integrationName}</span>}
            </Td>
            <Td className="whitespace-nowrap">{item.type.name}</Td>
            <Td className="max-w-xs truncate font-mono text-xs" title={item.path}>
              {item.path}
            </Td>
            <Td className="whitespace-nowrap">{formatDate(item.lastSeenAt)}</Td>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** 紐付いている Credential。2 件目からは件数だけを出す */
function LinkedCredential({ item }: { item: LocationItem }) {
  if (item.credentialName === null) return item.archivedAt ? '—' : <Badge tone="warning">未紐付け</Badge>
  return (
    <>
      <span className="[overflow-wrap:anywhere]">{item.credentialName}</span>
      {item.credentialCount > 1 && (
        <span className="whitespace-nowrap text-xs"> ほか {item.credentialCount - 1} 件</span>
      )}
    </>
  )
}
