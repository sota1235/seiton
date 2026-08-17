import Link from 'next/link'
import { DOC_SECTIONS, listDocs } from '@/lib/docs'

export default function DocsIndexPage() {
  const docs = listDocs()

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900">ドキュメント</h1>
      <p className="mt-2 text-sm text-gray-500">
        seiton のセットアップ手順と機能ガイド
      </p>

      {DOC_SECTIONS.map((section) => {
        const sectionDocs = docs.filter((doc) => doc.slug.startsWith(`${section.key}/`))
        if (sectionDocs.length === 0) return null
        return (
          <section key={section.key} className="mt-8">
            <h2 className="text-sm font-semibold text-gray-700">{section.title}</h2>
            <ul className="mt-3 border rounded-lg divide-y bg-white">
              {sectionDocs.map((doc) => (
                <li key={doc.slug}>
                  <Link href={`/docs/${doc.slug}`} className="block px-4 py-3 hover:bg-gray-50">
                    <span className="text-sm font-medium text-blue-600">{doc.title}</span>
                    <span className="block mt-0.5 text-xs text-gray-500">{doc.description}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
