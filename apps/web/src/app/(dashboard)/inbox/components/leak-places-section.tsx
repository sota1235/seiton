'use client'

import { ExternalLink } from '@/components/external-link'
import { List } from '@/components/ui/list'
import { Section, SectionCount } from '@/components/ui/section'
import { LEAK_DISMISSAL_REASON_LABELS, leakPlaceUrl, type LeakView } from '@/lib/leak'
import { formatDate } from '@/lib/utils'

export type LeakPlacesSectionProps = {
  leak: Pick<LeakView, 'dismissal' | 'places'>
  /** 何をすればよいか。対応不要にしている間は、代わりにその理由を出す */
  description: string
  actions?: React.ReactNode
}

/** キーが見つかった場所の一覧 */
export function LeakPlacesSection({ leak, description, actions }: LeakPlacesSectionProps) {
  const { dismissal, places } = leak
  return (
    <Section
      data-testid="leak-places-section"
      title={
        <>
          漏洩箇所
          <SectionCount count={places.length} />
        </>
      }
      actions={actions}
    >
      {dismissal ? (
        <div className="mb-4 space-y-1 text-sm">
          <p>
            {formatDate(dismissal.dismissedAt)} に{dismissal.dismissedByName}さんが対応不要にしました。理由:{' '}
            {LEAK_DISMISSAL_REASON_LABELS[dismissal.reason]}
          </p>
          {dismissal.note && (
            <p className="whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{dismissal.note}</p>
          )}
        </div>
      ) : (
        <p className="mb-4 text-sm">{description}</p>
      )}
      <List inSection>
        {places.map((place) => {
          const url = leakPlaceUrl(place)
          return (
            <li key={place.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
              <div className="min-w-0">
                {url ? (
                  <ExternalLink href={url} className="font-medium [overflow-wrap:anywhere]">
                    {place.repository}
                  </ExternalLink>
                ) : (
                  <p className="font-medium [overflow-wrap:anywhere]">{place.repository}</p>
                )}
                <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {place.path}:{place.line}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>
                  コミット <span className="font-mono">{place.commitSha.slice(0, 7)}</span>
                </span>
                <span>検出: {formatDate(place.firstDetectedAt)}</span>
              </div>
            </li>
          )
        })}
      </List>
    </Section>
  )
}
