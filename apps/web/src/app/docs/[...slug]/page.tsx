import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { DocsMarkdown } from '@/components/docs-markdown'
import { DocsNav } from '@/components/docs-nav'
import { getDoc, listDocs, listDocsNavSections } from '@/lib/docs'

type DocPageProps = {
  params: Promise<{ slug: string[] }>
}

// content/docs/ にあるドキュメントだけを許可する（未知の slug は 404）
export const dynamicParams = false

export function generateStaticParams() {
  return listDocs().map((doc) => ({ slug: doc.slug.split('/') }))
}

export async function generateMetadata({ params }: DocPageProps): Promise<Metadata> {
  const { slug } = await params
  const doc = getDoc(slug)
  return doc ? { title: doc.title, description: doc.description } : {}
}

export default async function DocPage({ params }: DocPageProps) {
  const { slug } = await params
  const doc = getDoc(slug)
  if (!doc) notFound()

  const sections = listDocsNavSections()

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 sm:px-6 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
      {/* 目次サイドバー。モバイルでは非表示（一覧ページと下の戻りリンクで代替する） */}
      <aside className="hidden lg:block">
        {/*
         * top-8 はこのラッパーの py-8 に合わせたオフセット。ヘッダーは sticky では
         * ないため max-h からはさらにヘッダー高さ分（約 3.5rem）を差し引き、
         * スクロール前の初期位置でも目次の下端がビューポート内に収まるようにする
         */}
        <div className="sticky top-8 max-h-[calc(100vh-6rem)] overflow-y-auto pb-4">
          <DocsNav sections={sections} />
        </div>
      </aside>
      {/* サイドバーが出ない幅では従来どおり中央寄せにする */}
      <main className="max-w-3xl min-w-0 mx-auto w-full lg:mx-0">
        <article className="bg-background border rounded-lg px-5 py-6 sm:px-8">
          <Link
            href="/docs"
            className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground mb-4"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            ドキュメント一覧
          </Link>
          <DocsMarkdown source={doc.body} />
        </article>
      </main>
    </div>
  )
}
