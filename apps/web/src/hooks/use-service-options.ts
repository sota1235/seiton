'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ServiceTypeOption } from '@/components/service-type-select'

type ActiveService = {
  id: string
  name: string
  keyTypes: { id: string; name: string }[]
  locationTypes: { id: string; name: string }[]
}

function useServiceOptions(enabled: boolean, mapTypes: (service: ActiveService) => { id: string; name: string }[]) {
  const [services, setServices] = useState<ServiceTypeOption[]>([])

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/services')
      if (res.ok) {
        const data = await res.json()
        setServices(
          ((data.services ?? []) as ActiveService[]).map((s) => ({ id: s.id, name: s.name, types: mapTypes(s) })),
        )
      }
    } catch (err) {
      console.error(err)
    }
  }, [mapTypes])

  useEffect(() => {
    if (!enabled) return
    async function load() {
      await reload()
    }
    load()
  }, [enabled, reload])

  return { services, reload }
}

const mapLocationTypes = (s: ActiveService) => s.locationTypes
const mapKeyTypes = (s: ActiveService) => s.keyTypes

/**
 * 手動 Location 用のサービス / ロケーションタイプ選択肢（/api/settings/services）。
 * ServiceTypeSelect 用に locationTypes → types へ正規化して返す。
 * enabled が true の間だけフェッチし、インライン作成後は reload で再取得する
 */
export function useLocationOptions(enabled: boolean) {
  return useServiceOptions(enabled, mapLocationTypes)
}

/**
 * Credential 用のサービス / キータイプ選択肢（/api/settings/services）。
 * ServiceTypeSelect 用に keyTypes → types へ正規化して返す
 */
export function useCredentialServiceOptions(enabled: boolean) {
  return useServiceOptions(enabled, mapKeyTypes)
}
