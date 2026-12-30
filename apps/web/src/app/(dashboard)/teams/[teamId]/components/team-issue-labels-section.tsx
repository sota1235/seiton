'use client'

import { useEffect, useState } from 'react'
import { formatIssueLabels } from '@seiton/shared'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { IssueLabelsDialog } from '@/components/issue-labels-dialog'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'

type TeamIssueLabels = { labels: string[]; canManage: boolean; isConnected: boolean }

/** このチームが管理するものから作成する Issue のラベル。Issue 用の接続がなければ出さない */
export function TeamIssueLabelsSection({ teamId }: { teamId: string }) {
  const apiPath = `/api/teams/${teamId}/issue-labels`
  const [loaded, setLoaded] = useState<TeamIssueLabels | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [showDialog, setShowDialog] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch(apiPath, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setLoaded((await res.json()) as TeamIssueLabels)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        console.error(err)
        setLoadFailed(true)
      })
    return () => controller.abort()
  }, [apiPath])

  if (!loadFailed && !loaded?.isConnected) return null

  return (
    <Section
      title="Issue のラベル"
      data-testid="team-issue-labels-section"
      actions={loaded?.canManage && <Button size="sm" onClick={() => setShowDialog(true)}>変更する</Button>}
    >
      <p className="mb-3 text-sm text-muted-foreground">
        このチームが管理する Credential / Location から作成する Issue に付けます。{' '}
        <DocsLink slug="integrations/github-issues" label="ラベルの決まり方を見る" />
      </p>
      {loadFailed && <ErrorBanner message="Issue のラベルを取得できませんでした。" />}
      {loaded && (
        <>
          {loaded.labels.length > 0 ? (
            <p className="font-mono text-sm [overflow-wrap:anywhere]">{formatIssueLabels(loaded.labels)}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Issue のラベルは設定されていません。</p>
          )}
          <IssueLabelsDialog
            open={showDialog}
            onClose={() => setShowDialog(false)}
            title="Issue のラベルを変更"
            label="Issue のラベル"
            saveUrl={apiPath}
            currentLabels={loaded.labels}
            onSaved={(labels) => setLoaded({ ...loaded, labels })}
          >
            空にすると、GitHub Issues の接続で決めた既定のラベルを付けます。
          </IssueLabelsDialog>
        </>
      )}
    </Section>
  )
}
