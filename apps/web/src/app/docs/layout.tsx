import type { Metadata } from 'next'
import Link from 'next/link'
import { DocsNav } from '@/components/docs-nav'
import { groupDocsBySection, listDocs } from '@/lib/docs'

/**
 * ユーザー向けドキュメントのレイアウト。
 *
 * (dashboard) グループの外に置いているため NextAuth のセッションを要求しない。
 * IAP は通過済みだが Google ログイン・組織所属が未完了のユーザー
 * （オンボーディング中）でもセットアップ手順を読めるようにするための配置
 * （docs/spec-user-docs.md §5.1）。
 *
 * lg 以上では左に目次サイドバー（DocsNav）を表示し、任意のドキュメントへ
 * 直接移動できるようにする。モバイルでは非表示（一覧ページと各ページの
 * 戻りリンクで代替する）。
 */

export const metadata: Metadata = {
  title: {
    template: '%s | seiton ドキュメント',
    default: 'seiton ドキュメント',
  },
}

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const sections = groupDocsBySection(listDocs())

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-baseline gap-3 sm:px-6">
          <Link href="/" className="text-lg font-bold tracking-tight text-gray-900">
            seiton
          </Link>
          <Link href="/docs" className="text-sm text-gray-500 hover:text-gray-700">
            ドキュメント
          </Link>
        </div>
      </header>
      <div className="max-w-6xl mx-auto px-4 py-8 sm:px-6 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
        <aside className="hidden lg:block">
          {/* ヘッダー（py-3 + border）とコンテンツ余白（py-8）分だけ下げて追従させる */}
          <div className="sticky top-8 max-h-[calc(100vh-4rem)] overflow-y-auto pb-4">
            <DocsNav sections={sections} />
          </div>
        </aside>
        {/* サイドバーが出ない幅では従来どおり中央寄せにする */}
        <main className="max-w-3xl min-w-0 mx-auto w-full lg:mx-0">{children}</main>
      </div>
    </div>
  )
}
