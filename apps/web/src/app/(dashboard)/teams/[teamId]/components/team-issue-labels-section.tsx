'use client'

import { useEffect, useState } from 'react'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { Section } from '@/components/ui/section'
import { TeamIssueLabels, type TeamIssueLabelsItem } from './team-issue-labels'

type Loaded = { canManage: boolean; integrations: TeamIssueLabelsItem[] }

/** このチームが管理するものから作成する Issue のラベル。Issue 連携を 1 つも接続していなければ出さない */
export function TeamIssueLabelsSection({ teamId }: { teamId: string }) {
  const apiPath = `/api/teams/${teamId}/issue-labels`
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch(apiPath, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setLoaded((await res.json()) as Loaded)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        console.error(err)
        setLoadFailed(true)
      })
    return () => controller.abort()
  }, [apiPath])

  if (!loadFailed && !loaded?.integrations.length) return null

  return (
    <Section title="Issue のラベル" data-testid="team-issue-labels-section">
      <p className="mb-3 text-sm text-muted-foreground">
        このチームが管理する Credential / Location から Issue を作成するときに付けます。{' '}
        <DocsLink slug="integrations/issue-labels" label="ラベルの決まり方を見る" />
      </p>
      {loadFailed && <ErrorBanner message="Issue のラベルを取得できませんでした。" />}
      {loaded && (
        <TeamIssueLabels
          items={loaded.integrations}
          canManage={loaded.canManage}
          onSave={(value) =>
            fetch(apiPath, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(value),
            })
          }
          onSaved={(saved) =>
            setLoaded({
              ...loaded,
              integrations: loaded.integrations.map((item) =>
                item.integrationType === saved.integrationType ? { ...item, ...saved } : item,
              ),
            })
          }
        />
      )}
    </Section>
  )
}
