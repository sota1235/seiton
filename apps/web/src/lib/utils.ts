import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * 外部サービスの設定ページ URL としてリンクにしてよいかを判定する。
 * スキャナやユーザー入力由来の値をそのまま href に渡すと javascript: 等を踏めるため、
 * https のみを許可する。
 */
export function isValidConfigUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

/**
 * 日時（分まで）の表示。SSR されるコンポーネントで使う場合、サーバーとブラウザの
 * タイムゾーン差で出力が変わりうるため、呼び出し側の要素に suppressHydrationWarning
 * を付けること（ハイドレーション後にブラウザのタイムゾーンで表示される）。
 */
export function formatDateTime(dateStr: string | Date): string {
  return new Date(dateStr).toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
