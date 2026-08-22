'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { DocsNavSection } from '@/lib/docs'
import { isActiveNavPath } from '@/lib/nav'

/**
 * ドキュメント詳細ページの左サイドバーに表示する目次。
 * 現在表示中のページをハイライトし、他のドキュメントへ直接移動できるようにする。
 * データ（セクション定義）は fs を使うサーバー側で解決して props で受け取る。
 */
export function DocsNav({ sections }: { sections: DocsNavSection[] }) {
  const pathname = usePathname()

  return (
    <nav aria-label="ドキュメント目次" className="space-y-6">
      {sections.map((section) => (
        <div key={section.title}>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
            {section.title}
          </p>
          <ul className="mt-2 space-y-1">
            {section.items.map((item) => {
              const active = isActiveNavPath(pathname, item.href)
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`block rounded-md px-2 py-1.5 text-sm ${
                      active
                        ? 'bg-gray-200/70 font-medium text-gray-900'
                        : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}
