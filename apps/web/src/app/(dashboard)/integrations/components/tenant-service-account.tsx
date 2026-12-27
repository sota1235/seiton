'use client'

import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { apiErrorMessage } from '@/lib/api-error'

export type TenantServiceAccount = {
  email: string
  /** 一意の ID（数字）。発行時に取得できなかったときは null */
  uniqueId: string | null
}

const PROVISIONING_FAILED = 'サービスアカウントの発行に失敗しました'

/**
 * キーレス方式で使うテナント SA を発行する。キーレスを選んだ時点で provision を呼ぶ
 *（発行 API は組織ごとに冪等）。
 *
 * requireUniqueId は、一意の ID がないと先へ進めない連携（Anthropic）で指定する
 */
export function useTenantServiceAccount({ requireUniqueId = false }: { requireUniqueId?: boolean } = {}) {
  const [serviceAccount, setServiceAccount] = useState<TenantServiceAccount | null>(null)
  const [isProvisioning, setIsProvisioning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function provision() {
    if (serviceAccount || isProvisioning) return

    setIsProvisioning(true)
    setError(null)
    try {
      const res = await fetch('/api/integrations/gcp/tenant-service-account', { method: 'POST' })
      if (!res.ok) {
        setError(await apiErrorMessage(res, PROVISIONING_FAILED))
        return
      }
      const data = (await res.json()) as { email?: unknown; uniqueId?: unknown }
      const uniqueId = typeof data.uniqueId === 'string' ? data.uniqueId : null
      if (typeof data.email !== 'string' || (requireUniqueId && !uniqueId)) {
        setError(PROVISIONING_FAILED)
        return
      }
      setServiceAccount({ email: data.email, uniqueId })
    } catch {
      setError(PROVISIONING_FAILED)
    } finally {
      setIsProvisioning(false)
    }
  }

  return { serviceAccount, isProvisioning, error, provision }
}

/** キーレスを選んだときの欄。発行中・失敗・発行済み（children）を出し分ける */
export function TenantServiceAccountPanel({
  tenant,
  children,
}: {
  tenant: ReturnType<typeof useTenantServiceAccount>
  children: ReactNode
}) {
  return (
    <div className="space-y-3 rounded-md bg-muted p-3">
      {tenant.isProvisioning && (
        <p className="text-xs text-muted-foreground">サービスアカウントを発行しています...</p>
      )}
      {tenant.error && (
        <div className="flex items-start gap-2">
          <p role="alert" className="flex-1 text-xs text-danger">{tenant.error}</p>
          {/* checked 済みラジオの再クリックでは change が発火しないため、明示的な再試行導線を置く */}
          <Button size="sm" onClick={() => void tenant.provision()}>
            再試行する
          </Button>
        </div>
      )}
      {tenant.serviceAccount && children}
    </div>
  )
}

/** 認証方式の選択肢。name は同じ画面のほかのラジオと重ならないようにする */
export function AuthMethodField<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string
  value: T | null
  options: { value: T; label: string; description: string }[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium">
        認証方式 <span className="text-danger">*</span>
      </legend>
      <div className="space-y-2">
        {options.map((option) => (
          <label key={option.value} className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 hover:bg-muted/50">
            <input
              type="radio"
              name={name}
              className="mt-0.5"
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="text-sm">
              <span className="font-medium">{option.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{option.description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
