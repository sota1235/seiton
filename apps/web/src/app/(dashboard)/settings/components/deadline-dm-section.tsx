'use client'

import { useState } from 'react'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { apiErrorMessage } from '@/lib/api-error'

const SAVE_ERROR = '管理者への DM の設定を保存できませんでした。'

export type DeadlineDmSectionProps = { initialEnabled: boolean; canManage: boolean }

/** 期限が近い・過ぎた Credential と、漏洩した Credential を、その管理者に DM で送るかの設定 */
export function DeadlineDmSection({ initialEnabled, canManage }: DeadlineDmSectionProps) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/settings/deadline-dm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      })
      if (res.ok) setEnabled(!enabled)
      else setError(await apiErrorMessage(res, SAVE_ERROR))
    } catch (err) {
      console.error(err)
      setError(SAVE_ERROR)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section title="管理者への DM" data-testid="deadline-dm-section">
      <p className="mb-4 text-sm text-muted-foreground">
        Credential の期限と漏洩を、その管理者に Slack の DM で送ります。期限は毎週月曜と当日に、漏洩は見つかったときに送ります。{' '}
        <DocsLink slug="settings/slack-notification" label="DM の宛先と内容を見る" />
      </p>
      {error && <ErrorBanner message={error} className="mb-3" />}
      <div className="flex flex-wrap items-center gap-3">
        <span role="status" className="text-sm">
          {enabled ? 'DM を送る設定です' : 'DM は送っていません'}
        </span>
        {canManage && (
          <Button onClick={toggle} busy={saving} busyLabel="保存中...">
            {enabled ? 'DM を止める' : 'DM を有効にする'}
          </Button>
        )}
      </div>
    </Section>
  )
}
