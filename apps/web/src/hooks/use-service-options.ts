'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ServiceTypeOption } from '@/components/service-type-select'

/**
 * 手動 Location 用のサービス / タイプ選択肢（/api/location-options）。
 * enabled が true の間だけフェッチし、インライン作成後は reload で再取得する
 */
export function useLocationOptions(enabled: boolean) {
  const [services, setServices] = useState<ServiceTypeOption[]>([])

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/location-options')
      if (res.ok) {
        const data = await res.json()
        setServices(data.services ?? [])
      }
    } catch (err) {
      console.error(err)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    async function load() {
      await reload()
    }
    load()
  }, [enabled, reload])

  return { services, reload }
}

/**
 * Credential 用のサービス / キータイプ選択肢（/api/settings/services）。
 * ServiceTypeSelect 用に keyTypes → types へ正規化して返す
 */
export function useCredentialServiceOptions(enabled: boolean) {
  const [services, setServices] = useState<ServiceTypeOption[]>([])

  const reload = useCallback(async () => {
    const res = await fetch('/api/settings/services')
    if (res.ok) {
      const data = await res.json()
      setServices(
        (data.services as { id: string; name: string; keyTypes: { id: string; name: string }[] }[]).map(
          (s) => ({ id: s.id, name: s.name, types: s.keyTypes }),
        ),
      )
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    async function load() {
      try {
        await reload()
      } catch (err) {
        console.error(err)
      }
    }
    load()
  }, [enabled, reload])

  return { services, reload }
}
