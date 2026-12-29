'use client'

import { Plus, X } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { sensitivityLabel } from '@/lib/constants'
import { Badge } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { Section, SectionCount } from '@/components/ui/section'
import { RowLink, Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table'
import { CredentialStatusBadges } from '../../../inventory/components/credential-status-badges'
import { ManagedBadge } from '@/components/managed-badge'
import { ServiceIcon } from '@/components/icons'

export type NoteCredentialRow = {
  id: string
  name: string | null
  serviceName: string | null
  keyTypeName: string | null
  identifierHint: string | null
  sensitivityLevel: string | null
  rotationPeriodDays: number | null
  lastRotatedAt: string | null
  status: string
  locationCount: number
  /** 接続中インテグレーションの管理 Credential（ノートから除外不可） */
  managedIntegration?: { id: string; displayName: string } | null
}

export type NoteCredentialTableProps = {
  credentials: NoteCredentialRow[]
  onAdd: () => void
  onRemove: (id: string) => void
  isRemoving: boolean
  /**
   * システムノート（自動生成）か。管理 Credential の除外がロックされるのは
   * システムノートのみで、通常ノートからの除外は接続中でも許可される（§5.3）
   */
  isSystemNote?: boolean
}

/**
 * 手動でノートから外せない行か。
 * インテグレーション接続中の管理 Credential は、システムノートからは外せない
 * （通常ノートからの除外は仕様上許可されている）
 */
function isLocked(cred: NoteCredentialRow, isSystemNote?: boolean): boolean {
  return !!isSystemNote && !!cred.managedIntegration
}

function typeLabel(cred: NoteCredentialRow): string {
  return [cred.serviceName, cred.keyTypeName].filter(Boolean).join(' / ')
}

export function NoteCredentialTable({ credentials, onAdd, onRemove, isRemoving, isSystemNote }: NoteCredentialTableProps) {
  return (
    <Section
      data-testid="note-credentials-section"
      title={
        <>
          Credential
          {credentials.length > 0 && <SectionCount count={credentials.length} />}
        </>
      }
      actions={
        <Button size="sm" icon={<Plus />} onClick={onAdd}>
          Credential を追加
        </Button>
      }
    >
      {credentials.length === 0 ? (
        <p className="text-sm text-muted-foreground">Credential はまだ紐付いていません。</p>
      ) : (
        <Table inSection>
          <TableHead>
            <Th className="pl-5">名前</Th>
            <Th>機密レベル</Th>
            <Th>ローテーション間隔</Th>
            <Th>最終ローテーション</Th>
            <Th>Location</Th>
            <Th className="pr-5">
              <span className="sr-only">操作</span>
            </Th>
          </TableHead>
          <TableBody>
            {credentials.map((cred) => {
              const locked = isLocked(cred, isSystemNote)
              return (
                <TableRow key={cred.id}>
                  <Td className="pl-5">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {cred.serviceName && <ServiceIcon serviceName={cred.serviceName} />}
                      {/* 名前がない行は、サービスとキータイプを見出しにする */}
                      <RowLink href={`/inventory/credentials/${cred.id}`}>
                        {cred.name ?? (typeLabel(cred) || '名前未設定')}
                      </RowLink>
                      <CredentialStatusBadges credential={{ status: cred.status }} />
                      {cred.managedIntegration && (
                        <ManagedBadge integrationName={cred.managedIntegration.displayName} />
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs">
                      {cred.name && <span>{typeLabel(cred)}</span>}
                      {cred.name && cred.identifierHint && ' / '}
                      {cred.identifierHint && <span className="font-mono">••••{cred.identifierHint}</span>}
                    </span>
                  </Td>
                  <Td>{cred.sensitivityLevel ? sensitivityLabel(cred.sensitivityLevel) : '—'}</Td>
                  <Td className="whitespace-nowrap">
                    {cred.rotationPeriodDays !== null ? `${cred.rotationPeriodDays}日` : '—'}
                  </Td>
                  <Td className="whitespace-nowrap">{cred.lastRotatedAt ? formatDate(cred.lastRotatedAt) : '—'}</Td>
                  <Td className="whitespace-nowrap">
                    {cred.locationCount === 0 ? (
                      <Badge tone="warning">未紐付け</Badge>
                    ) : (
                      `${cred.locationCount} 箇所`
                    )}
                  </Td>
                  <Td className="pr-5 text-right">
                    {/* disabled な要素はマウスイベントを発火せず title が出ないため、
                        ツールチップは外側の span に持たせる。ボタン自体は
                        aria-label で名前を保ち、押せない状態のまま表示し続ける */}
                    <span title={locked ? '手動で連携を解除できません' : 'ノートから外す'} className="inline-flex">
                      <IconButton
                        label="ノートから外す"
                        title={undefined}
                        icon={<X />}
                        onClick={() => onRemove(cred.id)}
                        disabled={isRemoving || locked}
                      />
                    </span>
                  </Td>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </Section>
  )
}
