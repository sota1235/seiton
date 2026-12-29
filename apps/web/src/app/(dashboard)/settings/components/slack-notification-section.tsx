'use client'

import { useEffect, useState } from 'react'
import { usePermission } from '@/components/auth/permission-provider'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadingIndicator } from '@/components/loading-indicator'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
import { apiErrorMessage } from '@/lib/api-error'
import { useSlackChannelChoices } from '@/lib/use-slack-channel-choices'
import { SlackNotificationForm } from './slack-notification-form'

const API_PATH = '/api/settings/slack-notification'
const SAVE_ERROR = 'Slack 通知の設定を保存できませんでした。'

export function SlackNotificationSection() {
  const { can } = usePermission()
  const canManage = can('settings', 'update')
  const [loaded, setLoaded] = useState<{ channelId: string | null } | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const { choices, reloading, reload, markJoined } = useSlackChannelChoices(`${API_PATH}/channels`, canManage)

  useEffect(() => {
    const controller = new AbortController()
    fetch(API_PATH, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setLoaded((await res.json()) as { channelId: string | null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        console.error(err)
        setLoadFailed(true)
      })
    return () => controller.abort()
  }, [])

  async function handleSave(channelId: string | null): Promise<string | null> {
    try {
      const res = await fetch(API_PATH, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId }),
      })
      if (!res.ok) return await apiErrorMessage(res, SAVE_ERROR)
      setLoaded({ channelId })
      if (channelId) markJoined(channelId)
      return null
    } catch (err) {
      console.error(err)
      return SAVE_ERROR
    }
  }

  function renderBody() {
    if (loadFailed) return <ErrorBanner message="Slack 通知の設定を取得できませんでした。" />
    if (!loaded || (canManage && !choices)) return <LoadingIndicator className="py-4" />
    if (!canManage || !choices) {
      return (
        <DescriptionList>
          <DescriptionItem term="チャンネル ID">{loaded.channelId}</DescriptionItem>
        </DescriptionList>
      )
    }
    return (
      <SlackNotificationForm
        channelId={loaded.channelId}
        choices={choices}
        reloading={reloading}
        onReload={reload}
        onSave={handleSave}
      />
    )
  }

  return (
    <Section title="Slack 通知" data-testid="slack-notification-section">
      <p className="mb-4 text-sm text-muted-foreground">
        期限が近い・過ぎた Credential は毎日 1 回まとめて、漏洩したキーは見つかったときに、Slack
        に送ります。通知チャンネルのあるチームが管理するものは、チームのチャンネルに送ります。{' '}
        <DocsLink slug="settings/slack-notification" label="Slack 通知の設定方法を見る" />
      </p>
      {renderBody()}
    </Section>
  )
}
