'use client'

import { ExternalLink } from 'lucide-react'
import type { DeploymentInfo } from '@/lib/deployment-info'

export type DeploymentInfoSectionProps = {
  info: DeploymentInfo
}

function formatBuiltAt(builtAt: string): string {
  const date = new Date(builtAt)
  if (Number.isNaN(date.getTime())) return builtAt
  return date.toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * いま動いているのがどのコミット・ブランチかを表示する。
 * staging は共有環境で、誰のどのブランチがデプロイされているか分からなくなるため
 */
export function DeploymentInfoSection({ info }: DeploymentInfoSectionProps) {
  return (
    <section className="mb-8" data-testid="deployment-info-section">
      <h3 className="text-sm font-semibold text-gray-700 mb-3">デプロイ情報</h3>
      {!info.isBuilt ? (
        <div className="border rounded-lg px-4 py-3">
          <p className="text-sm text-gray-500">
            ローカル開発環境で動作しています（ビルド情報はデプロイされたイメージにのみ含まれます）。
          </p>
        </div>
      ) : (
        <div className="border rounded-lg divide-y">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-sm text-gray-600 shrink-0">コミット</span>
            {info.commitUrl ? (
              <a
                href={info.commitUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline font-mono"
              >
                {info.shortCommitSha}
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <code className="text-sm text-gray-900 bg-gray-50 border rounded px-2 py-0.5 select-all font-mono">
                {info.shortCommitSha}
              </code>
            )}
          </div>
          {info.branch && (
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="text-sm text-gray-600 shrink-0">ブランチ</span>
              <code className="text-sm text-gray-900 bg-gray-50 border rounded px-2 py-0.5 select-all break-all min-w-0">
                {info.branch}
              </code>
            </div>
          )}
          {info.builtAt && (
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="text-sm text-gray-600 shrink-0">ビルド日時</span>
              <span className="text-sm text-gray-900">{formatBuiltAt(info.builtAt)}</span>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
