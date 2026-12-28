'use client'

import { useCallback, useEffect, useState } from 'react'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Field, Select } from '@/components/ui/field'
import { apiErrorMessage } from '@/lib/api-error'
import type { InputRequestItem } from './task-row'

type Person = { id: string; name: string; email: string }

/** Location の管理者を先に並べる。はじめに選んでおくのは、管理者がいるときだけ */
async function loadPeople(locationId: string, signal: AbortSignal): Promise<{ admins: Person[]; others: Person[] }> {
  const [usersRes, locationRes] = await Promise.all([
    fetch('/api/users', { signal }),
    fetch(`/api/inventory/${locationId}`, { signal }),
  ])
  if (!usersRes.ok || !locationRes.ok) throw new Error('Failed to fetch')
  const { items } = (await usersRes.json()) as { items: Person[] }
  const { admins } = (await locationRes.json()) as { admins: { userId: string }[] }
  const adminIds = new Set(admins.map(({ userId }) => userId))
  return {
    admins: items.filter(({ id }) => adminIds.has(id)),
    others: items.filter(({ id }) => !adminIds.has(id)),
  }
}

/** 未紐付けの Location の情報の入力を、Slack の DM で誰かに依頼する */
export function RequestInputDialog({
  target,
  onClose,
  onRequested,
}: {
  target: { locationId: string; title: string }
  onClose: () => void
  onRequested: (request: InputRequestItem) => void
}) {
  const { locationId, title } = target
  const [people, setPeople] = useState<{ admins: Person[]; others: Person[] } | null>(null)
  const [hasLoadFailed, setHasLoadFailed] = useState(false)
  const [userId, setUserId] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (signal: AbortSignal) => {
      setHasLoadFailed(false)
      try {
        const loaded = await loadPeople(locationId, signal)
        if (signal.aborted) return
        setPeople(loaded)
        setUserId(loaded.admins[0]?.id ?? '')
      } catch (err) {
        if (signal.aborted) return
        console.error(err)
        setHasLoadFailed(true)
      }
    },
    [locationId],
  )

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setIsSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/input-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId, userId }),
      })
      if (!res.ok) {
        setError(await apiErrorMessage(res, '依頼に失敗しました'))
        return
      }
      const { inputRequest } = (await res.json()) as { inputRequest: InputRequestItem }
      onRequested(inputRequest)
      onClose()
    } catch {
      setError('依頼に失敗しました')
    } finally {
      setIsSubmitting(false)
    }
  }

  const options = (group: Person[]) =>
    group.map((person) => (
      <option key={person.id} value={person.id}>
        {person.name}（{person.email}）
      </option>
    ))

  return (
    <Dialog open onClose={onClose} title="Slack で入力を依頼">
      {hasLoadFailed ? (
        <div className="p-5">
          <LoadError onRetry={() => load(new AbortController().signal)} />
        </div>
      ) : !people ? (
        <div className="p-5">
          <LoadingIndicator />
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 p-5">
          <p className="text-sm [overflow-wrap:anywhere]">
            「{title}」が何のキーかを、Slack の DM で聞きます。相手は Slack の中で回答できます。
          </p>
          <Field htmlFor="input-request-user" label="依頼する相手" required>
            <Select
              id="input-request-user"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              required
            >
              <option value="" disabled>
                選択してください
              </option>
              {people.admins.length > 0 && <optgroup label="この Location の管理者">{options(people.admins)}</optgroup>}
              {people.others.length > 0 && <optgroup label="ほかのメンバー">{options(people.others)}</optgroup>}
            </Select>
          </Field>
          <DocsLink slug="inventory/request-input" label="依頼のしかたと、届く内容" />
          {error && <ErrorBanner message={error} />}
          <FormFooter
            onCancel={onClose}
            submitLabel="依頼を送る"
            busyLabel="送信中..."
            isSubmitting={isSubmitting}
            disabled={!userId}
          />
        </form>
      )}
    </Dialog>
  )
}
