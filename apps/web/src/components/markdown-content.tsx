'use client'

import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import { isExternalMarkdownUrl, sanitizeMarkdownUrl } from '@/lib/markdown-url'

/**
 * ユーザーが書いた Markdown を安全に描画するコンポーネント。
 *
 * XSS 対策の方針（詳細は docs/specs/spec-note.md §9.6 を参照）:
 * 1. react-markdown は AST から React 要素を組み立てるため dangerouslySetInnerHTML を使わない
 * 2. rehype-raw を入れないので生 HTML は要素にならない。さらに remarkHtmlAsText で
 *    ただのテキストへ落とし、書いた内容が黙って消えないようにする
 * 3. rehype-sanitize（GitHub 相当の allowlist）を通し、想定外のタグ・属性を除去する
 * 4. リンク URL は sanitizeMarkdownUrl でスキームを allowlist 判定する
 * 5. 画像は描画せず代替テキストのみ表示する（外部リクエストによる情報漏洩の防止）
 */

type MdastNode = { type: string; children?: MdastNode[] }

/**
 * Markdown 中の生 HTML をテキストノードへ変換する remark プラグイン。
 * react-markdown は生 HTML を無視する（何も描画しない）ため、そのままだと
 * `<b>foo</b>` と書いた内容が消えてしまう。文字列として見せることで挙動を明示する。
 */
function remarkHtmlAsText() {
  return (tree: unknown) => {
    const visit = (node: MdastNode) => {
      if (node.type === 'html') node.type = 'text'
      node.children?.forEach(visit)
    }
    visit(tree as MdastNode)
  }
}

// remarkBreaks: 単一の改行を <br> にする。CommonMark 既定では単一改行が空白へ
// 畳み込まれるが、メモ欄は「改行したら改行される」ことを期待して書かれており、
// Markdown 化以前に書かれた既存のメモが 1 行に潰れるのも避けたいため有効にする
const REMARK_PLUGINS: Options['remarkPlugins'] = [remarkGfm, remarkBreaks, remarkHtmlAsText]
// GitHub 相当の allowlist。生 HTML は remarkHtmlAsText で潰しているが、
// 将来プラグインを足したときの取りこぼしを防ぐ二重の防御として通しておく
const REHYPE_PLUGINS: Options['rehypePlugins'] = [[rehypeSanitize, defaultSchema]]
// 脚注（GFM）の見出し・戻りリンクは既定が英語のため日本語にする
const REMARK_REHYPE_OPTIONS: Options['remarkRehypeOptions'] = {
  footnoteLabel: '脚注',
  footnoteBackLabel: '本文へ戻る',
}

/**
 * Markdown の見出しレベルを描画上の見出しへ写像する。
 * メモはページ内のセクション（h3）配下に置かれるため、h4 以下へずらして
 * 見出し階層が飛ばないようにする。
 */
type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

const HEADING_STYLE: Record<HeadingLevel, { tag: 'h4' | 'h5' | 'h6'; className: string }> = {
  1: { tag: 'h4', className: 'text-base font-semibold text-gray-900 mt-4 mb-2 first:mt-0' },
  2: { tag: 'h4', className: 'text-sm font-semibold text-gray-900 mt-4 mb-2 first:mt-0' },
  3: { tag: 'h5', className: 'text-sm font-semibold text-gray-800 mt-3 mb-1.5 first:mt-0' },
  4: { tag: 'h6', className: 'text-sm font-medium text-gray-800 mt-3 mb-1.5 first:mt-0' },
  5: { tag: 'h6', className: 'text-xs font-semibold text-gray-700 mt-3 mb-1 first:mt-0' },
  6: { tag: 'h6', className: 'text-xs font-medium text-gray-600 mt-3 mb-1 first:mt-0' },
}

function heading(level: HeadingLevel) {
  const { tag: Tag, className } = HEADING_STYLE[level]
  const Heading = ({ children }: { children?: ReactNode }) => <Tag className={className}>{children}</Tag>
  Heading.displayName = `MarkdownHeading${level}`
  return Heading
}

function MarkdownLink({ href, children }: ComponentPropsWithoutRef<'a'>) {
  const safeHref = typeof href === 'string' ? sanitizeMarkdownUrl(href) : null

  // 許可されないスキーム（javascript: 等）はリンクにせず、文言だけを残す
  if (!safeHref) return <span className="text-gray-700">{children}</span>

  if (!isExternalMarkdownUrl(safeHref)) {
    return (
      <a href={safeHref} className="text-blue-600 underline underline-offset-2 hover:text-blue-800 break-all">
        {children}
      </a>
    )
  }

  return (
    <a
      href={safeHref}
      target="_blank"
      // noopener: 遷移先から window.opener 経由で操作されるのを防ぐ
      // noreferrer: 社内 URL やノート ID を Referer で外部へ漏らさない
      // nofollow: 外部サイトのランキング操作に悪用されないようにする
      rel="noopener noreferrer nofollow"
      className="text-blue-600 underline underline-offset-2 hover:text-blue-800 break-all"
    >
      {children}
    </a>
  )
}

const COMPONENTS: Components = {
  h1: heading(1),
  h2: heading(2),
  h3: heading(3),
  h4: heading(4),
  h5: heading(5),
  h6: heading(6),
  p: ({ children }) => <p className="text-sm text-gray-700 leading-relaxed my-2 first:mt-0 last:mb-0">{children}</p>,
  a: MarkdownLink,
  strong: ({ children }) => <strong className="font-semibold text-gray-900">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="line-through text-gray-500">{children}</del>,
  ul: ({ children }) => <ul className="list-disc pl-5 my-2 space-y-1 text-sm text-gray-700">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 my-2 space-y-1 text-sm text-gray-700">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed marker:text-gray-400">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-gray-200 pl-3 my-2 text-sm text-gray-500">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-gray-200" />,
  // pre 直下の code は装飾を打ち消し、コードブロックとして見せる
  pre: ({ children }) => (
    <pre className="my-2 p-3 rounded-md bg-gray-50 border border-gray-200 overflow-x-auto text-xs font-mono text-gray-800 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit">
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="px-1 py-0.5 rounded bg-gray-100 text-xs font-mono text-gray-800">{children}</code>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="min-w-full text-sm border border-gray-200">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-gray-50">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-gray-200 last:border-b-0">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-1.5 text-left font-semibold text-gray-700">{children}</th>,
  td: ({ children }) => <td className="px-3 py-1.5 text-gray-700 align-top">{children}</td>,
  // タスクリストのチェックボックス。渡された属性は使わず、常に読み取り専用で描画する
  input: ({ checked }) => (
    <input type="checkbox" checked={checked === true} readOnly disabled className="mr-1.5 align-middle" />
  ),
  // 画像は描画しない（外部ホストへのリクエストで閲覧者の IP / UA が漏れるため）
  img: ({ alt }) => <span className="text-xs text-gray-400">[画像は表示されません{alt ? `: ${alt}` : ''}]</span>,
}

export type MarkdownContentProps = {
  /** Markdown ソース（ユーザー入力） */
  source: string
  className?: string
}

export function MarkdownContent({ source, className }: MarkdownContentProps) {
  return (
    <div className={className} data-testid="markdown-content">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        remarkRehypeOptions={REMARK_REHYPE_OPTIONS}
        components={COMPONENTS}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
}
