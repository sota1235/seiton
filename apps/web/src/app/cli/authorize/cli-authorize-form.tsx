'use client'

import { useState } from 'react'
import { CLI_LOGIN_SCOPES } from '@seiton/shared'
import { ApiTokenFields, INITIAL_API_TOKEN_INPUT } from '@/components/api-token-fields'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { apiErrorMessage } from '@/lib/api-error'
import { cliCallbackUrl } from '@/lib/cli-auth'
import { isLoginRequired } from '@/lib/login-required'

const APPROVE_ERROR = '承認に失敗しました。'

export type CliAuthorizeFormProps = {
  email: string
  organizationName: string
  /** CLI が 127.0.0.1 で待ち受けているポート */
  port: number
  state: string
  codeChallenge: string
  /** CLI が Cloud IAP を通過するために使うサービスアカウント。IAP を使わない環境では null */
  iapServiceAccount: string | null
}

export function CliAuthorizeForm({
  email,
  organizationName,
  port,
  state,
  codeChallenge,
  iapServiceAccount,
}: CliAuthorizeFormProps) {
  const [input, setInput] = useState({ ...INITIAL_API_TOKEN_INPUT, name: 'seiton CLI' })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/cli/auth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, name: input.name.trim(), codeChallenge }),
      })
      // 画面を開いている間にログインが切れた。読み込み直すと、ログイン後にこの画面へ戻る
      if (await isLoginRequired(res)) {
        window.location.reload()
        return
      }
      if (!res.ok) {
        setError(await apiErrorMessage(res, APPROVE_ERROR))
        setSubmitting(false)
        return
      }
      const { code } = (await res.json()) as { code: string }
      // 以降の案内は CLI 側のページが表示する。遷移が終わるまでボタンは無効のままにする
      window.location.assign(
        cliCallbackUrl(port, {
          code,
          state,
          ...(iapServiceAccount ? { iap_service_account: iapServiceAccount } : {}),
        }),
      )
    } catch (err) {
      console.error(err)
      setError(APPROVE_ERROR)
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{organizationName}</span> の{' '}
        <span className="font-medium text-foreground break-all">{email}</span>{' '}
        として、このパソコンの CLI から操作できるようにします。
      </p>
      <p className="text-sm border border-warning-border bg-warning-subtle text-warning rounded-md px-3 py-2">
        自分で <code>seiton auth login</code> を実行した場合だけ承認してください。
      </p>
      {error && <ErrorBanner message={error} />}
      <ApiTokenFields value={input} onChange={setInput} scopes={CLI_LOGIN_SCOPES} />
      <p className="text-xs text-muted-foreground">
        30 日間使わないと、有効期限の前でもログインが切れます。
      </p>
      <FormFooter
        onCancel={() => window.location.assign(cliCallbackUrl(port, { error: 'access_denied', state }))}
        submitLabel="承認"
        busyLabel="承認中..."
        isSubmitting={submitting}
        cancelDisabled={submitting}
        disabled={!input.name.trim()}
      />
    </form>
  )
}
