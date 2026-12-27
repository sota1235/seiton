const PREFIX = 'seiton:last-list-query:'

/** 詳細画面から元の表示に戻れるよう、最後に見た一覧のクエリを覚える */
export function rememberListQuery(path: string, query: string): void {
  try {
    sessionStorage.setItem(PREFIX + path, query)
  } catch {
    // ストレージが使えない環境では、初期表示の一覧に戻るだけなので無視する
  }
}

export function lastListQuery(path: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + path)
  } catch {
    return null
  }
}
