'use client'

import { useEffect, useState } from 'react'
import { usePermission } from '@/components/auth/permission-provider'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadingIndicator } from '@/components/loading-indicator'
import { apiErrorMessage } from '@/lib/api-error'
import { useSlackChannelChoices } from '@/lib/use-slack-channel-choices'
import { TeamSlackChannels } from './team-slack-channels'

async function mutate(url: string, init: RequestInit, fallback: string): Promise<string | null> {
  try {
    const res = await fetch(url, init)
    return res.ok ? null : await apiErrorMessage(res, fallback)
  } catch (err) {
    console.error(err)
    return fallback
  }
}

export function TeamSlackChannelsSection({ teamId }: { teamId: string }) {
  const { role } = usePermission()
  const apiPath = `/api/teams/${teamId}/slack-channels`
  const [loaded, setLoaded] = useState<{ channelIds: string[]; canManage: boolean } | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const canManage = loaded?.canManage ?? false
  const { choices, reloading, reload, markJoined } = useSlackChannelChoices(
    `/api/teams/${teamId}/slack-channel-options`,
    canManage,
  )

  useEffect(() => {
    const controller = new AbortController()
    fetch(apiPath, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setLoaded((await res.json()) as { channelIds: string[]; canManage: boolean })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        console.error(err)
        setLoadFailed(true)
      })
    return () => controller.abort()
  }, [apiPath])

  function setChannelIds(update: (channelIds: string[]) => string[]) {
    setLoaded((prev) => prev && { ...prev, channelIds: update(prev.channelIds) })
  }

  async function handleAdd(channelId: string) {
    const error = await mutate(
      apiPath,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channelId }) },
      '通知チャンネルを追加できませんでした。',
    )
    if (error) return error
    setChannelIds((ids) => [...ids, channelId])
    markJoined(channelId)
    return null
  }

  async function handleRemove(channelId: string) {
    const error = await mutate(
      `${apiPath}/${channelId}`,
      { method: 'DELETE' },
      '通知チャンネルを削除できませんでした。',
    )
    if (error) return error
    setChannelIds((ids) => ids.filter((id) => id !== channelId))
    return null
  }

  return (
    <section className="mt-8" data-testid="team-slack-channels-section">
      <h3 className="text-sm font-semibold text-gray-900 mb-1">通知チャンネル</h3>
      <p className="text-sm text-gray-500 mb-1">
        このチームが管理する Credential の期限を、毎日 1 回まとめて Slack に送ります。
      </p>
      <div className="mb-3">
        <DocsLink slug="settings/slack-notification" label="Slack 通知の設定方法を見る" />
      </div>
      {loadFailed && <ErrorBanner message="通知チャンネルを取得できませんでした。" />}
      {!loadFailed && (!loaded || (canManage && !choices)) && <LoadingIndicator />}
      {loaded && (!canManage || choices) && (
        <TeamSlackChannels
          channelIds={loaded.channelIds}
          canManage={canManage}
          canEnterId={role === 'admin'}
          choices={choices}
          reloading={reloading}
          onReload={reload}
          onAdd={handleAdd}
          onRemove={handleRemove}
        />
      )}
    </section>
  )
}
