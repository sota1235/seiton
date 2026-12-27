'use client'

import Link from 'next/link'
import { AlertTriangle, Plus, X } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { SensitivityBadge } from '../../components/note-card'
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
    <div className="border rounded-lg p-4 bg-white" data-testid="note-credentials-section">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900">
          Credentials ({credentials.length})
        </h3>
        <button
          onClick={onAdd}
          className="flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-gray-900 text-white hover:bg-gray-700 transition-colors"
        >
          <Plus className="w-3 h-3" />
          追加
        </button>
      </div>

      {credentials.length === 0 ? (
        <p className="text-sm text-gray-400 py-2">Credential はまだ紐付いていません。</p>
      ) : (
        <div className="overflow-x-auto -mx-4 px-4">
          <table className="min-w-[700px] w-full text-sm">
            <thead className="border-b">
              <tr className="text-left text-xs text-gray-500">
                <th className="py-2 pr-4 font-medium">Credential</th>
                <th className="py-2 pr-4 font-medium">機密性</th>
                <th className="py-2 pr-4 font-medium">ローテ周期</th>
                <th className="py-2 pr-4 font-medium">最終ローテ</th>
                <th className="py-2 pr-4 font-medium">Location</th>
                <th className="py-2 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {credentials.map((cred) => (
                <tr key={cred.id} className="hover:bg-gray-50 transition-colors">
                  <td className="py-2.5 pr-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/inventory/credentials/${cred.id}`}
                        className="font-medium text-gray-900 hover:text-blue-600 transition-colors break-all"
                      >
                        {cred.serviceName && (
                          <ServiceIcon serviceName={cred.serviceName} className="w-4 h-4 inline-block align-text-bottom mr-1.5" />
                        )}
                        {/* 名前がない行は、サービスと種別を見出しにする */}
                        {cred.name ?? (typeLabel(cred) || cred.id)}
                      </Link>
                      {cred.status === 'archived' && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                          アーカイブ
                        </span>
                      )}
                      {cred.managedIntegration && (
                        <ManagedBadge integrationName={cred.managedIntegration.displayName} />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500">
                      {cred.name && typeLabel(cred)}
                      {cred.identifierHint && <span className="font-mono text-gray-400">••••{cred.identifierHint}</span>}
                    </div>
                  </td>
                  <td className="py-2.5 pr-4">
                    <SensitivityBadge level={cred.sensitivityLevel} />
                  </td>
                  <td className="py-2.5 pr-4 text-gray-600">
                    {cred.rotationPeriodDays !== null
                      ? `${cred.rotationPeriodDays}日`
                      : <span className="text-gray-400">--</span>}
                  </td>
                  <td className="py-2.5 pr-4 text-gray-600 text-xs">
                    {cred.lastRotatedAt
                      ? formatDate(cred.lastRotatedAt)
                      : <span className="text-gray-400">--</span>}
                  </td>
                  <td className="py-2.5 pr-4">
                    {cred.locationCount === 0 ? (
                      <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">
                        <AlertTriangle className="w-3 h-3" />
                        未登録
                      </span>
                    ) : (
                      <span className="text-gray-600">{cred.locationCount} 箇所</span>
                    )}
                  </td>
                  <td className="py-2.5 text-right">
                    {/* disabled な要素はマウスイベントを発火せず title が出ないため、
                        ツールチップは外側の span に持たせる。ボタン自体は
                        aria-label で名前を保ち、押せない状態のまま表示し続ける */}
                    <span
                      title={
                        isLocked(cred, isSystemNote)
                          ? '手動で連携を解除できません'
                          : 'ノートから外す'
                      }
                      className="inline-flex"
                    >
                      <button
                        onClick={() => onRemove(cred.id)}
                        disabled={isRemoving || isLocked(cred, isSystemNote)}
                        aria-label="ノートから外す"
                        className="text-gray-400 hover:text-red-500 transition-colors disabled:text-gray-300 disabled:cursor-not-allowed disabled:hover:text-gray-300"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
