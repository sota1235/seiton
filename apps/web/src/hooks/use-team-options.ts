'use client'

import { useEffect, useState } from 'react'

export type TeamOption = {
  id: string
  name: string
}

/**
 * 組織のチーム一覧（/api/teams）。
 * enabled が true になったときだけフェッチする（ダイアログの open に連動させる想定）
 */
export function useTeamOptions(enabled: boolean) {
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return

    let cancelled = false
    async function load() {
      try {
        const res = await fetch('/api/teams')
        if (!res.ok) throw new Error('Failed to fetch teams')
        const data = await res.json()
        if (cancelled) return
        setTeams(data.items ?? [])
        setError(null)
      } catch (err) {
        if (cancelled) return
        setTeams([])
        setError('チーム一覧の取得に失敗しました')
        console.error(err)
      }
    }
    load()

    return () => {
      cancelled = true
    }
  }, [enabled])

  return { teams, error }
}
