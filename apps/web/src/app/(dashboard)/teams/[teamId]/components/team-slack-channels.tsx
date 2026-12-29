'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { ErrorBanner } from '@/components/error-banner'
import { SlackChannelCombobox, slackChannelLabel } from '@/components/slack-channel-combobox'
import { Button, IconButton } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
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

  const reloadButton = (
    <Button onClick={onReload} busy={reloading} busyLabel="取得中...">
      一覧を更新
    </Button>
  )

  return (
    <div>
      {error && <ErrorBanner message={error} className="mb-3" />}
      {channelIds.length === 0 ? (
        <p className="text-sm text-muted-foreground">通知チャンネルは設定されていません。</p>
      ) : (
        <ul className="divide-y" aria-label="通知チャンネル">
          {channelIds.map((channelId) => {
            const channel = byId.get(channelId)
            const label = channel ? slackChannelLabel(channel) : channelId
            return (
              <li key={channelId} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {label}
                  {channel?.isExternal && (
                    <span className="block text-xs text-danger">
                      Credential の名前が社外の人にも見えるため、削除してください。
                    </span>
                  )}
                </span>
                {canManage && (
                  <IconButton
                    label={`${label} を削除`}
                    icon={<X />}
                    disabled={busy}
                    onClick={() => void run(() => onRemove(channelId))}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {showForm && (
        <form onSubmit={handleAdd} className="mt-3 border-t pt-3">
          <Field
            htmlFor={FIELD_ID}
            label={channels ? '追加するチャンネル' : '追加するチャンネル ID'}
            hint={hint}
          >
            <div className="flex flex-wrap items-center gap-2">
              {channels ? (
                <SlackChannelCombobox
                  id={FIELD_ID}
                  channels={channels.filter((channel) => !channelIds.includes(channel.id))}
                  value={value}
                  onSelect={setValue}
                />
              ) : (
                <Input
                  id={FIELD_ID}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="C0123456789"
                  maxLength={50}
                  className="w-80 max-w-full font-mono"
                />
              )}
              <Button type="submit" disabled={busy || !value.trim()}>
                追加する
              </Button>
              {reloadButton}
            </div>
          </Field>
        </form>
      )}
      {canManage && !showForm && (
        <div className="mt-3 space-y-2">
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          {reloadButton}
        </div>
      )}
    </div>
  )
}
