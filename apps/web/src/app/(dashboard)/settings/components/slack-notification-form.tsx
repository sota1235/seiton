'use client'

import { useState } from 'react'
import { slackChannelIdSchema } from '@/lib/schemas'
import { ErrorBanner } from '@/components/error-banner'

export type SlackNotificationFormProps = {
  channelId: string | null
  canManage: boolean
  /** 保存する。失敗したらエラーメッセージを返す */
  onSave: (channelId: string | null) => Promise<string | null>
}

export function SlackNotificationForm({ channelId, canManage, onSave }: SlackNotificationFormProps) {
  const [value, setValue] = useState(channelId ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!canManage) {
    return (
      <div className="border rounded-lg flex items-center justify-between px-4 py-3">
        <span className="text-sm text-gray-600">チャンネル ID</span>
        <span className="text-sm text-gray-900">{channelId ?? '未設定'}</span>
      </div>
    )
  }

  const next = value.trim() || null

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
      <label htmlFor="slack-channel-id" className="block text-sm text-gray-600 mb-1">
        チャンネル ID
      </label>
      <div className="flex items-center gap-2">
        <input
          id="slack-channel-id"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setSaved(false)
          }}
          placeholder="C0123456789"
          maxLength={50}
          className="w-56 text-sm border rounded-md px-3 py-1.5 font-mono"
        />
        <button
          type="submit"
          disabled={saving || next === channelId}
          className="text-sm px-3 py-1.5 rounded bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          {saving ? '保存中...' : '保存'}
        </button>
        {saved && (
          <span role="status" className="text-sm text-green-700">
            保存しました
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">空にして保存すると、通知を止めます。</p>
    </form>
  )
}
