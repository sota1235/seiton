'use client'

import { useState } from 'react'
import { parseAllowedDomains } from '@seiton/shared'
import { ErrorBanner } from '@/components/error-banner'
import { Button } from '@/components/ui/button'
import { Field, Textarea } from '@/components/ui/field'
import { apiErrorMessage } from '@/lib/api-error'

const FIELD_ID = 'allowed-domains'
const SAVE_ERROR = '参加のしかたを保存できませんでした。'

type JoinPolicy = 'invite_only' | 'domain'

const POLICIES: { value: JoinPolicy; label: string; description: string }[] = [
  { value: 'invite_only', label: '招待のみ', description: 'Users で招待した人だけが入れます。' },
  {
    value: 'domain',
    label: '指定ドメインを許可',
    description: '許可したドメインの人は、ログインすると自動でメンバーになります。ほかのドメインの人も招待できます。',
  },
]

/**
 * 組織への参加のしかたの編集。方式そのものは保存せず、許可するドメインが 1 つもなければ
 * 「招待のみ」として扱う（docs/adr/024-organization-creation-and-joining.md）
 */
export function JoinPolicyForm({ initialDomains }: { initialDomains: string[] }) {
  const [savedText, setSavedText] = useState(initialDomains.join('\n'))
  const [text, setText] = useState(savedText)
  const savedPolicy: JoinPolicy = savedText ? 'domain' : 'invite_only'
  const [policy, setPolicy] = useState(savedPolicy)
  const unchanged = policy === savedPolicy && (policy === 'invite_only' || text === savedText)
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
    const parsed = parseAllowedDomains(policy === 'domain' ? text.split('\n') : [])
    if ('error' in parsed) {
      setInputError(parsed.error)
      return
    }
    if (policy === 'domain' && parsed.domains.length === 0) {
      setInputError('ドメインを 1 つ以上入力してください')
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
      <fieldset disabled={saving} className="space-y-2">
        <legend className="sr-only">参加のしかた</legend>
        {POLICIES.map(({ value, label, description }) => (
          <label key={value} className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input
              type="radio"
              name="join-policy"
              className="mt-1"
              checked={policy === value}
              onChange={() => {
                setPolicy(value)
                setInputError(null)
                setSaved(false)
              }}
              aria-describedby={`join-policy-${value}`}
            />
            <span>
              <span className="block font-medium">{label}</span>
              <span id={`join-policy-${value}`} className="block text-muted-foreground">
                {description}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {policy === 'domain' && (
        <Field
          htmlFor={FIELD_ID}
          label="許可するドメイン"
          hint="1 行に 1 つ入力します。"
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
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" disabled={unchanged} busy={saving} busyLabel="保存中...">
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
