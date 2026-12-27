'use client'

import { useState } from 'react'
import { slackChannelIdSchema } from '@/lib/schemas'
import type { SlackChannelChoices } from '@/lib/use-slack-channel-choices'
import { ErrorBanner } from '@/components/error-banner'
import { SlackChannelCombobox } from '@/components/slack-channel-combobox'

export type SlackNotificationFormProps = {
  channelId: string | null
  choices: SlackChannelChoices
  reloading: boolean
  onReload: () => void
  /** 保存する。失敗したらエラーメッセージを返す */
  onSave: (channelId: string | null) => Promise<string | null>
}

const FIELD_ID = 'slack-channel'

export function SlackNotificationForm({
  channelId,
  choices,
  reloading,
  onReload,
  onSave,
}: SlackNotificationFormProps) {
  const [value, setValue] = useState(channelId ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const next = value.trim() || null
  const channels = 'channels' in choices ? choices.channels : null

  const selected = channels?.find((channel) => channel.id === value)

  let hint = '見つからない非公開チャンネルは、Slack でチャンネルに App を招待してから一覧を更新してください。'
  if ('unavailableReason' in choices) {
    hint = `${choices.unavailableReason}チャンネル ID を直接入力してください。空にして保存すると、通知を止めます。`
  } else if (choices.reloadError) {
    hint = `${choices.reloadError}前回の一覧を表示しています。`
  } else if (selected?.isExternal) {
    hint = '社外と共有しているチャンネルです。Credential の名前が社外の人にも見えるため、別のチャンネルに変更してください。'
  } else if (selected && !selected.isMember) {
    hint = '保存すると、Slack App がこのチャンネルに参加します。'
  } else if (choices.truncated) {
    hint = 'チャンネルが多いため、一部だけを表示しています。見つからないときは、Slack でチャンネルに App を招待してください。'
  }

  function change(newValue: string) {
    setValue(newValue)
    setSaved(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaved(false)
    setError(null)
    const invalid = next === null ? null : slackChannelIdSchema.safeParse(next).error?.issues[0]
    if (invalid) {
      setError(invalid.message)
      return
    }
    setSaving(true)
    const message = await onSave(next)
    setSaving(false)
    if (message) setError(message)
    else setSaved(true)
  }

  return (
    <form onSubmit={handleSubmit} className="border rounded-lg px-4 py-3">
      {error && <ErrorBanner message={error} className="mb-3" />}
      <label htmlFor={FIELD_ID} className="block text-sm text-gray-600 mb-1">
        {channels ? 'チャンネル' : 'チャンネル ID'}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {channels ? (
          <SlackChannelCombobox
            id={FIELD_ID}
            channels={channels}
            value={value}
            noneLabel="通知しない"
            onSelect={change}
          />
        ) : (
          <input
            id={FIELD_ID}
            value={value}
            onChange={(e) => change(e.target.value)}
            placeholder="C0123456789"
            maxLength={50}
            className="w-72 text-sm border rounded-md px-3 py-1.5 font-mono"
          />
        )}
        <button
          type="submit"
          disabled={saving || next === channelId}
          className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          {saving ? '保存中...' : '保存'}
        </button>
        <button
          type="button"
          onClick={onReload}
          disabled={reloading}
          className="text-sm px-3 py-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          {reloading ? '取得中...' : '一覧を更新'}
        </button>
        {saved && (
          <span role="status" className="text-sm text-green-700">
            保存しました
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">
        {hint}
      </p>
    </form>
  )
}
