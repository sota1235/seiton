import Link from 'next/link'
import { DOC_SECTIONS, listDocs, type DocMeta } from '@/lib/docs'

/** その他: DOC_SECTIONS に未登録のディレクトリに置かれたドキュメントの受け皿 */
const FALLBACK_SECTION_TITLE = 'その他'

/**
 * ドキュメントを DOC_SECTIONS の順にグルーピングする。
 * どのセクションにも属さないものは「その他」へ回し、一覧から漏れないようにする
 * （新しいディレクトリを追加したときに、ページは生成されるのに一覧に出ない
 * という気づきにくい状態を避ける）。
 */
type DocSectionGroup = { title: string; docs: DocMeta[] }

function groupDocsBySection(docs: DocMeta[]): DocSectionGroup[] {
  // DOC_SECTIONS は as const のため title がリテラル型になる。
  // フォールバックの見出しを push できるよう string 型で受ける
  const groups: DocSectionGroup[] = DOC_SECTIONS.map((section) => ({
    title: section.title,
    docs: docs.filter((doc) => doc.slug.startsWith(`${section.key}/`)),
  }))

  const known = new Set(groups.flatMap((group) => group.docs.map((doc) => doc.slug)))
  const rest = docs.filter((doc) => !known.has(doc.slug))
  if (rest.length > 0) groups.push({ title: FALLBACK_SECTION_TITLE, docs: rest })

  return groups.filter((group) => group.docs.length > 0)
}

export default function DocsIndexPage() {
  const sections = groupDocsBySection(listDocs())

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900">ドキュメント</h1>
      <p className="mt-2 text-sm text-gray-500">
        seiton のセットアップ手順と機能ガイド
      </p>

      {sections.map((section) => (
        <section key={section.title} className="mt-8">
          <h2 className="text-sm font-semibold text-gray-700">{section.title}</h2>
          <ul className="mt-3 border rounded-lg divide-y bg-white">
            {section.docs.map((doc) => (
              <li key={doc.slug}>
                <Link href={`/docs/${doc.slug}`} className="block px-4 py-3 hover:bg-gray-50">
                  <span className="text-sm font-medium text-blue-600">{doc.title}</span>
                  <span className="block mt-0.5 text-xs text-gray-500">{doc.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
