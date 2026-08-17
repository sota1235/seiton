import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { DocsMarkdown } from '@/components/docs-markdown'
import { getDoc, listDocs } from '@/lib/docs'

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

  return (
    <article className="bg-white border rounded-lg px-5 py-6 sm:px-8">
      <Link
        href="/docs"
        className="inline-flex items-center gap-0.5 text-xs text-gray-500 hover:text-gray-700 mb-4"
      >
        <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
        ドキュメント一覧
      </Link>
      <DocsMarkdown source={doc.body} />
    </article>
  )
}
