'use client'

import Link from 'next/link'
import { AlertTriangle, Plus, X } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { SensitivityBadge } from '../../components/note-card'
import { ManagedBadge } from '@/components/managed-badge'

export type NoteCredentialRow = {
  id: string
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
                <th className="py-2 pr-4 font-medium">サービス / 種別</th>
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
                    <Link
                      href={`/inventory/credentials/${cred.id}`}
                      className="text-gray-900 hover:text-blue-600 transition-colors"
                    >
                      {[cred.serviceName, cred.keyTypeName].filter(Boolean).join(' / ') || cred.id}
                    </Link>
                    {cred.identifierHint && (
                      <span className="ml-1.5 text-xs font-mono text-gray-400">
                        ••••{cred.identifierHint}
                      </span>
                    )}
                    {cred.status === 'revoked' && (
                      <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                        revoked
                      </span>
                    )}
                    {cred.managedIntegration && (
                      <ManagedBadge
                        integrationName={cred.managedIntegration.displayName}
                        className="ml-1.5"
                      />
                    )}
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
                    <button
                      onClick={() => onRemove(cred.id)}
                      disabled={isRemoving || (!!isSystemNote && !!cred.managedIntegration)}
                      title={
                        isSystemNote && cred.managedIntegration
                          ? 'インテグレーション接続中は除外できません。切断は インテグレーション管理 から行えます'
                          : 'ノートから外す'
                      }
                      className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-gray-400"
                    >
                      <X className="w-4 h-4" />
                    </button>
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
