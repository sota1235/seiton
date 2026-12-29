import { useState } from 'react'

/** 一覧で選んだもの。行ではなく、操作の対象を表すキーで持つ。一覧の表示を切り替えたら clear する */
export function useSelection() {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set())

  const toggle = (key: string, isSelected: boolean) =>
    setKeys((prev) => {
      const next = new Set(prev)
      if (isSelected) next.add(key)
      else next.delete(key)
      return next
    })

  return {
    has: (key: string) => keys.has(key),
    toggle,
    replace: (next: Iterable<string>) => setKeys(new Set(next)),
    clear: () => setKeys(new Set()),
  }
}
