'use client'

import { useState } from 'react'
import { parseAllowedDomains } from '@seiton/shared'
import { ErrorBanner } from '@/components/error-banner'
import { Button } from '@/components/ui/button'
import { Field, Textarea } from '@/components/ui/field'
import { apiErrorMessage } from '@/lib/api-error'

const FIELD_ID = 'allowed-domains'
const SAVE_ERROR = '参加のしかたを保存できませんでした。'

/** 招待なしで組織に入れるドメインの編集。1 行に 1 つ入力する */
export function AllowedDomainsForm({ initialDomains }: { initialDomains: string[] }) {
  const [savedText, setSavedText] = useState(initialDomains.join('\n'))
  const [text, setText] = useState(savedText)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [inputError, setInputError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  async function save(domains: string[]): Promise<string | null> {
    try {
      const res = await fetch('/api/settings/allowed-domains', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains }),
      })
      return res.ok ? null : await apiErrorMessage(res, SAVE_ERROR)
    } catch (err) {
      console.error(err)
      return SAVE_ERROR
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaved(false)
    setInputError(null)
    setSaveError(null)
    const parsed = parseAllowedDomains(text.split('\n'))
    if ('error' in parsed) {
      setInputError(parsed.error)
      return
    }
    setSaving(true)
    const message = await save(parsed.domains)
    setSaving(false)
    if (message) {
      setSaveError(message)
      return
    }
    const next = parsed.domains.join('\n')
    setSavedText(next)
    setText(next)
    setSaved(true)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {saveError && <ErrorBanner message={saveError} />}
      <Field
        htmlFor={FIELD_ID}
        label="許可するドメイン"
        hint="1 行に 1 つ入力します。空にすると、新しい人は参加できません。"
        error={inputError}
      >
        <Textarea
          id={FIELD_ID}
          rows={3}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setSaved(false)
          }}
          disabled={saving}
          placeholder="example.com"
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={inputError !== null}
          aria-describedby={inputError ? `${FIELD_ID}-hint ${FIELD_ID}-error` : `${FIELD_ID}-hint`}
          className="block max-w-md"
        />
      </Field>
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" disabled={text === savedText} busy={saving} busyLabel="保存中...">
          保存する
        </Button>
        {saved && (
          <span role="status" className="text-sm text-muted-foreground">
            保存しました
          </span>
        )}
      </div>
    </form>
  )
}
