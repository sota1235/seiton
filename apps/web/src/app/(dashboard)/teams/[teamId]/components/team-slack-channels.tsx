'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { ErrorBanner } from '@/components/error-banner'
import { SlackChannelCombobox, slackChannelLabel } from '@/components/slack-channel-combobox'
import { slackChannelIdSchema } from '@/lib/schemas'
import type { SlackChannelChoices } from '@/lib/use-slack-channel-choices'

const FIELD_ID = 'team-slack-channel'

export type TeamSlackChannelsProps = {
  channelIds: string[]
  canManage: boolean
  /** 一覧を取得できないときに、チャンネル ID を直接入力できるか（admin のみ） */
  canEnterId: boolean
  /** 変更できない人には一覧を取得しないため null */
  choices: SlackChannelChoices | null
  reloading: boolean
  onReload: () => void
  /** 追加・削除する。失敗したらエラーメッセージを返す */
  onAdd: (channelId: string) => Promise<string | null>
  onRemove: (channelId: string) => Promise<string | null>
}

export function TeamSlackChannels({
  channelIds,
  canManage,
  canEnterId,
  choices,
  reloading,
  onReload,
  onAdd,
  onRemove,
}: TeamSlackChannelsProps) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const channels = choices && 'channels' in choices ? choices.channels : null
  const unavailableReason = choices && 'unavailableReason' in choices ? choices.unavailableReason : null
  const byId = new Map(channels?.map((channel) => [channel.id, channel]))
  const selected = byId.get(value)
  const showForm = canManage && (channels !== null || canEnterId)

  async function run(action: () => Promise<string | null>): Promise<boolean> {
    setBusy(true)
    setError(null)
    const message = await action()
    setBusy(false)
    setError(message)
    return message === null
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    const channelId = value.trim()
    const invalid = slackChannelIdSchema.safeParse(channelId).error?.issues[0]
    if (invalid) {
      setError(invalid.message)
      return
    }
    if (await run(() => onAdd(channelId))) setValue('')
  }

  let hint: string | null = null
  if (unavailableReason) {
    hint = `${unavailableReason}${canEnterId ? 'チャンネル ID を直接入力してください。' : '時間をおいて一覧を更新しても直らないときは、チャンネルの追加を admin に依頼してください。'}`
  } else if (choices && 'reloadError' in choices && choices.reloadError) {
    hint = `${choices.reloadError}前回の一覧を表示しています。`
  } else if (selected && !selected.isMember) {
    hint = '追加すると、Slack App がこのチャンネルに参加します。'
  } else if (choices && 'truncated' in choices && choices.truncated) {
    hint = 'チャンネルが多いため、一部だけを表示しています。見つからないときは、Slack でチャンネルに App を招待してください。'
  } else if (channels) {
    hint = '見つからない非公開チャンネルは、Slack でチャンネルに App を招待してから一覧を更新してください。'
  }

  return (
    <div className="border rounded-lg px-4 py-3">
      {error && <ErrorBanner message={error} className="mb-3" />}
      {channelIds.length === 0 ? (
        <p className="text-sm text-gray-500">通知チャンネルは設定されていません。</p>
      ) : (
        <ul className="divide-y" aria-label="通知チャンネル">
          {channelIds.map((channelId) => {
            const channel = byId.get(channelId)
            const label = channel ? slackChannelLabel(channel) : channelId
            return (
              <li key={channelId} className="flex items-center justify-between py-2 text-sm text-gray-900">
                <span>
                  {label}
                  {channel?.isExternal && (
                    <span className="block text-xs text-red-600">
                      Credential の名前が社外の人にも見えるため、削除してください。
                    </span>
                  )}
                </span>
                {canManage && (
                  <button
                    type="button"
                    aria-label={`${label} を削除`}
                    disabled={busy}
                    onClick={() => void run(() => onRemove(channelId))}
                    className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-50 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {showForm && (
        <form onSubmit={handleAdd} className="mt-3">
          <label htmlFor={FIELD_ID} className="block text-sm text-gray-600 mb-1">
            {channels ? '追加するチャンネル' : '追加するチャンネル ID'}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {channels ? (
              <SlackChannelCombobox
                id={FIELD_ID}
                channels={channels.filter((channel) => !channelIds.includes(channel.id))}
                value={value}
                onSelect={setValue}
              />
            ) : (
              <input
                id={FIELD_ID}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="C0123456789"
                maxLength={50}
                className="w-80 text-sm border rounded-md px-3 py-1.5 font-mono"
              />
            )}
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
            >
              追加
            </button>
          </div>
        </form>
      )}
      {canManage && (
        <button
          type="button"
          onClick={onReload}
          disabled={reloading}
          className="mt-3 text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          {reloading ? '取得中...' : '一覧を更新'}
        </button>
      )}
      {canManage && hint && <p className="mt-2 text-xs text-gray-500">{hint}</p>}
    </div>
  )
}
