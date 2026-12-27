import { startTransition, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { rememberListQuery } from '@/lib/last-list-query'

export type UseListViewOptions<T> = {
  /** 一覧のパス（例: /notes） */
  path: string
  /** URL のクエリから表示状態を復元する。不正な値は未指定として扱う */
  parse: (params: Pick<URLSearchParams, 'get'>) => T
  /** 表示状態をクエリ文字列にする */
  toQuery: (view: T) => string
}

/**
 * 一覧の表示状態（タブ・絞り込み・ページ）を URL に残す。詳細画面から戻ったときに同じ表示へ戻れる。
 * parse と toQuery は、描画のたびに作り直さずモジュールに置いた関数を渡す
 */
export function useListView<T>({ path, parse, toQuery }: UseListViewOptions<T>) {
  const searchParams = useSearchParams()
  const [view, setView] = useState<T>(() => parse(searchParams))

  // 入力中の値（特に日本語の変換中）が URL の反映待ちで遅れないよう、画面の状態は state を正とする。
  // router.replace は 1 文字ごとにサーバーへ問い合わせるため、履歴の書き換えだけを行う
  const updateView = useCallback(
    (patch: Partial<T>) => {
      const next = { ...view, ...patch }
      setView(next)
      const query = toQuery(next)
      window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname)
    },
    [view, toQuery],
  )

  // サイドバーなど、この画面の外から URL が変わったときは URL に合わせる。
  // searchParams は自分の書き換えより遅れて届くことがあるため、実際の URL と比べる
  useEffect(() => {
    const current = parse(new URLSearchParams(window.location.search))
    startTransition(() => setView((prev) => (toQuery(prev) === toQuery(current) ? prev : current)))
  }, [searchParams, parse, toQuery])

  useEffect(() => {
    rememberListQuery(path, toQuery(view))
  }, [path, toQuery, view])

  return [view, updateView] as const
}
