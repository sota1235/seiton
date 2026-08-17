import { BookOpen } from 'lucide-react'

export type DocsLinkProps = {
  /** リンク先ドキュメントの slug（例: 'integrations/github'）。apps/web/content/docs/ 配下と対応 */
  slug: string
  label: string
  className?: string
}

/**
 * ユーザー向けドキュメント（/docs）への導線リンク。
 *
 * 主な設置場所が入力途中のダイアログ（クレデンシャルフォーム等）のため、
 * 遷移でフォーム内容を失わせないよう常に新しいタブで開く。
 */
export function DocsLink({ slug, label, className = '' }: DocsLinkProps) {
  return (
    <a
      href={`/docs/${slug}`}
      target="_blank"
      rel="noopener"
      className={`inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 hover:underline underline-offset-2 ${className}`}
    >
      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
      {label}
    </a>
  )
}
