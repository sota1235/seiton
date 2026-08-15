'use client'

import { useEffect, useState } from 'react'

export type OrganizationUserOption = {
  id: string
  name: string
  email: string
}

/**
 * 組織のユーザー一覧とログイン中のユーザー ID（/api/users）。
 * 管理者選択の初期値にログインユーザーを使うため currentUserId も併せて返す。
 * enabled が true になったときだけフェッチする（ダイアログの open に連動させる想定）
 */
export function useOrganizationUsers(enabled: boolean) {
  const [users, setUsers] = useState<OrganizationUserOption[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return

    let cancelled = false
    async function load() {
      try {
        const res = await fetch('/api/users')
        if (!res.ok) throw new Error('Failed to fetch users')
        const data = await res.json()
        if (cancelled) return
        setUsers(data.items ?? [])
        setCurrentUserId(data.currentUserId ?? null)
        setError(null)
      } catch (err) {
        if (cancelled) return
        setUsers([])
        setCurrentUserId(null)
        setError('ユーザー一覧の取得に失敗しました')
        console.error(err)
      }
    }
    load()

    return () => {
      cancelled = true
    }
  }, [enabled])

  return { users, currentUserId, error }
}

/**
 * 作成ダイアログの「管理者」選択状態。
 * ダイアログが開くたびにログイン中のユーザー自身を既定値として設定し、
 * ユーザーが編集した内容はそのダイアログが閉じるまで保持する。
 *
 * `adminUserIds` はユーザー一覧の取得が終わるまで `undefined` を返す。
 * この値をそのままリクエストに載せることで、取得前の送信や `/api/users` の失敗時は
 * フィールドが未指定となり、サーバー側の既定値（＝作成者を管理者にする）が適用される。
 * 空配列は「管理者なしで作成する」という明示的な指定として扱われるため、
 * 未確定の状態と混同してはならない
 */
export function useAdminSelection(enabled: boolean) {
  const { users, currentUserId, error } = useOrganizationUsers(enabled)
  const { adminUserIds, setAdminUserIds } = useAdminDefault(enabled, currentUserId)

  return { users, currentUserId, adminUserIds, setAdminUserIds, usersError: error }
}

/**
 * ログイン中のユーザーを既定の管理者として保持する state。
 * ユーザー一覧を呼び出し側で取得済みの場合（props で渡ってくる場合）はこちらを使う。
 * 戻り値の意味は useAdminSelection と同じで、`currentUserId` が判明するまでは undefined
 */
export function useAdminDefault(enabled: boolean, currentUserId: string | null) {
  const [adminUserIds, setAdminUserIds] = useState<string[] | undefined>(undefined)
  const [defaultAppliedFor, setDefaultAppliedFor] = useState<string | null>(null)

  // 既定値の適用はレンダー中に行う（effect 内の setState による再レンダーを避ける）
  if (!enabled) {
    // 閉じている間は「未適用」に戻し、次に開いたときに既定値を入れ直す
    if (defaultAppliedFor !== null) {
      setDefaultAppliedFor(null)
      setAdminUserIds(undefined)
    }
  } else if (currentUserId && defaultAppliedFor !== currentUserId) {
    setDefaultAppliedFor(currentUserId)
    setAdminUserIds([currentUserId])
  }

  return { adminUserIds, setAdminUserIds }
}
