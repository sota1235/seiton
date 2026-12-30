import { useState } from 'react'

/**
 * 一覧で選んだもの。行ではなく、操作の対象を表すキーで持つ。
 * scope は一覧の表示条件。変わったら、見えなくなったものを選んだままにしないよう選択を消す
 */
export function useSelection(scope: string) {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set())
  const [currentScope, setCurrentScope] = useState(scope)
  if (scope !== currentScope) {
    setCurrentScope(scope)
    setKeys(new Set())
  }

  return {
    has: (key: string) => keys.has(key),
    toggle: (key: string, isSelected: boolean) =>
      setKeys((prev) => {
        const next = new Set(prev)
        if (isSelected) next.add(key)
        else next.delete(key)
        return next
      }),
    replace: (next: Iterable<string>) => setKeys(new Set(next)),
  }
}
