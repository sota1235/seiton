import Link from 'next/link'
import { groupDocsBySection, listDocs } from '@/lib/docs'

export default function DocsIndexPage() {
  const sections = groupDocsBySection(listDocs())

  return (
    <main className="max-w-3xl mx-auto px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-foreground">ドキュメント</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        seiton のセットアップ手順と機能ガイド
      </p>

      {sections.map((section) => (
        <section key={section.title} className="mt-8">
          <h2 className="text-sm font-semibold text-foreground">{section.title}</h2>
          <ul className="mt-3 border rounded-lg divide-y bg-background">
            {section.docs.map((doc) => (
              <li key={doc.slug}>
                <Link href={`/docs/${doc.slug}`} className="block px-4 py-3 hover:bg-muted/50">
                  <span className="text-sm font-medium text-link underline underline-offset-2">{doc.title}</span>
                  <span className="block mt-0.5 text-xs text-muted-foreground">{doc.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
