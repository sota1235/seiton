'use client'

import { ExternalLink } from '@/components/external-link'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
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
    <Section title="デプロイ情報" data-testid="deployment-info-section">
      {info.isBuilt ? (
        <DescriptionList>
          <DescriptionItem term="コミット" className="font-mono">
            {info.commitUrl ? (
              <ExternalLink href={info.commitUrl}>{info.shortCommitSha}</ExternalLink>
            ) : (
              info.shortCommitSha
            )}
          </DescriptionItem>
          {info.branch && (
            <DescriptionItem term="ブランチ" className="font-mono">
              {info.branch}
            </DescriptionItem>
          )}
          {info.builtAt && <DescriptionItem term="ビルド日時">{formatBuiltAt(info.builtAt)}</DescriptionItem>}
        </DescriptionList>
      ) : (
        <p className="text-sm text-muted-foreground">
          ローカル開発環境で動作しています（ビルド情報はデプロイされたイメージにのみ含まれます）。
        </p>
      )}
    </Section>
  )
}
