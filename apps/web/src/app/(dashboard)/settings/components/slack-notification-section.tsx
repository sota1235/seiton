'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePermission } from '@/components/auth/permission-provider'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadingIndicator } from '@/components/loading-indicator'
import { apiErrorMessage } from '@/lib/api-error'
import type { SlackChannelList } from '@/lib/slack-channels'
import { SlackNotificationForm, type SlackChannelChoices } from './slack-notification-form'

const API_PATH = '/api/settings/slack-notification'
const SAVE_ERROR = 'Slack 通知の設定を保存できませんでした。'
const CHANNELS_ERROR = 'Slack のチャンネルを取得できませんでした。'

async function fetchChoices(refresh: boolean): Promise<SlackChannelChoices> {
  try {
    const res = await fetch(`${API_PATH}/channels${refresh ? '?refresh=true' : ''}`)
    if (!res.ok) return { unavailableReason: await apiErrorMessage(res, CHANNELS_ERROR) }
    return (await res.json()) as SlackChannelList
  } catch (err) {
    console.error(err)
    return { unavailableReason: CHANNELS_ERROR }
  }
}

export function SlackNotificationSection() {
  const { can } = usePermission()
  const canManage = can('settings', 'update')
  const [loaded, setLoaded] = useState<{ channelId: string | null } | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [choices, setChoices] = useState<SlackChannelChoices | null>(null)
  const [reloading, setReloading] = useState(true)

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

  // 取得が重なっても、最後に始めた取得の結果だけを使う
  const latestLoad = useRef(0)
  const loadChoices = useCallback((refresh: boolean) => {
    const loadId = ++latestLoad.current
    void fetchChoices(refresh).then((result) => {
      if (loadId !== latestLoad.current) return
      setChoices(result)
      setReloading(false)
    })
  }, [])

  useEffect(() => {
    if (canManage) loadChoices(false)
  }, [canManage, loadChoices])

  async function handleSave(channelId: string | null): Promise<string | null> {
    try {
      const res = await fetch(API_PATH, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId }),
      })
      if (!res.ok) return await apiErrorMessage(res, SAVE_ERROR)
      setLoaded({ channelId })
      // 保存で参加済みになるため、手元の一覧にも反映する
      setChoices((prev) =>
        prev && 'channels' in prev
          ? { ...prev, channels: prev.channels.map((c) => (c.id === channelId ? { ...c, isMember: true } : c)) }
          : prev,
      )
      return null
    } catch (err) {
      console.error(err)
      return SAVE_ERROR
    }
  }

  function renderBody() {
    if (loadFailed) return <ErrorBanner message="Slack 通知の設定を取得できませんでした。" />
    if (!loaded || (canManage && !choices)) return <LoadingIndicator />
    if (!canManage || !choices) {
      return (
        <div className="border rounded-lg flex items-center justify-between px-4 py-3">
          <span className="text-sm text-gray-600">チャンネル ID</span>
          <span className="text-sm text-gray-900">{loaded.channelId ?? '未設定'}</span>
        </div>
      )
    }
    return (
      <SlackNotificationForm
        channelId={loaded.channelId}
        choices={choices}
        reloading={reloading}
        onReload={() => {
          setReloading(true)
          loadChoices(true)
        }}
        onSave={handleSave}
      />
    )
  }

  return (
    <section className="mb-8" data-testid="slack-notification-section">
      <h3 className="text-sm font-semibold text-gray-700 mb-1">Slack 通知</h3>
      <p className="text-sm text-gray-500 mb-1">
        期限が近い・過ぎた Credential を、毎日 1 回まとめて Slack に送ります。
      </p>
      <div className="mb-3">
        <DocsLink slug="settings/slack-notification" label="Slack 通知の設定方法を見る" />
      </div>
      {renderBody()}
    </section>
  )
}
