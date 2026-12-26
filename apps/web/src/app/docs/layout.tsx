import type { Metadata } from 'next'
import Link from 'next/link'

/**
 * ユーザー向けドキュメントのレイアウト。
 *
 * (dashboard) グループの外に置いているため NextAuth のセッションを要求しない。
 * IAP は通過済みだが Google ログイン・組織所属が未完了のユーザー
 * （オンボーディング中）でもセットアップ手順を読めるようにするための配置
 * （docs/specs/spec-user-docs.md §5.1）。
 *
 * ここではヘッダーだけを提供し、コンテンツ幅は各ページが持つ。
 * 一覧ページは 3xl の 1 カラム、詳細ページは lg 以上で目次サイドバー付きの
 * 2 カラム（6xl）になるため、ヘッダー幅を両者に追随させて左端を揃える。
 */

export const metadata: Metadata = {
  title: {
    template: '%s | seiton ドキュメント',
    default: 'seiton ドキュメント',
  },
}

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b">
        <div className="max-w-3xl lg:max-w-6xl mx-auto px-4 py-3 flex items-baseline gap-3 sm:px-6">
          <Link href="/" className="text-lg font-bold tracking-tight text-gray-900">
            seiton
          </Link>
          <Link href="/docs" className="text-sm text-gray-500 hover:text-gray-700">
            ドキュメント
          </Link>
        </div>
      </header>
      {children}
    </div>
  )
}
