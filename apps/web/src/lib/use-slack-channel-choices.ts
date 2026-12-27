'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiErrorMessage } from './api-error'
import type { SlackChannelList } from './slack-channels'

/** 選べるチャンネル。取得できなければ理由を持つ */
export type SlackChannelChoices = SlackChannelList | { unavailableReason: string }

const LOAD_ERROR = 'Slack のチャンネルを取得できませんでした。'

async function fetchChoices(url: string, refresh: boolean): Promise<SlackChannelChoices> {
  try {
    const res = await fetch(`${url}${refresh ? '?refresh=true' : ''}`)
    if (!res.ok) return { unavailableReason: await apiErrorMessage(res, LOAD_ERROR) }
    return (await res.json()) as SlackChannelList
  } catch (err) {
    console.error(err)
    return { unavailableReason: LOAD_ERROR }
  }
}

/** Slack チャンネルの一覧を取得する。enabled が true になるまでは取得しない */
export function useSlackChannelChoices(url: string, enabled: boolean) {
  const [choices, setChoices] = useState<SlackChannelChoices | null>(null)
  const [reloading, setReloading] = useState(true)
  // 取得が重なっても、最後に始めた取得の結果だけを使う
  const latestLoad = useRef(0)

  const load = useCallback(
    (refresh: boolean) => {
      const loadId = ++latestLoad.current
      void fetchChoices(url, refresh).then((result) => {
        if (loadId !== latestLoad.current) return
        setChoices(result)
        setReloading(false)
      })
    },
    [url],
  )

  useEffect(() => {
    if (enabled) load(false)
  }, [enabled, load])

  const reload = useCallback(() => {
    setReloading(true)
    load(true)
  }, [load])

  /** 保存すると Slack App が参加するため、手元の一覧にも反映する */
  const markJoined = useCallback((channelId: string) => {
    setChoices((prev) =>
      prev && 'channels' in prev
        ? { ...prev, channels: prev.channels.map((c) => (c.id === channelId ? { ...c, isMember: true } : c)) }
        : prev,
    )
  }, [])

  return { choices, reloading, reload, markJoined }
}
