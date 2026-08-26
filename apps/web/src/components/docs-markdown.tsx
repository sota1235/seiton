import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * ユーザー向けドキュメント（apps/web/content/docs/）の Markdown を描画するコンポーネント。
 *
 * MarkdownContent（ユーザー入力の Note 向け）とは別物としてあえて分けている。
 * あちらは信頼できない入力が前提のため画像の非表示・見出しの h4 以下への降格などの
 * ハードニングを持つが、ここで扱うのはリポジトリにコミットされビルド時に確定する
 * 第一者コンテンツなので、画像・h1〜h3・スクリーンショットを含む通常のドキュメント
 * 描画を行う（rehype-raw を入れないため、生 HTML が要素化されない点は同じ）。
 */

const REMARK_PLUGINS: Options['remarkPlugins'] = [remarkGfm]

/**
 * 本文中のリンクは外部・ドキュメント間の相互参照を問わず新しいタブで開く。
 * 読んでいる手順から離脱させないための統一ルールで、UI からの導線（DocsLink）と
 * 挙動を揃えている。外部サイトへは Referer を送らないよう noreferrer も付ける。
 *
 * 例外はページ内アンカー（`#...`）で、同じページの該当位置へスクロールさせたいため
 * 同一タブのままにする（別タブにすると同じページが二重に開いてしまう）。
 */
function MarkdownAnchor({ href, children }: ComponentPropsWithoutRef<'a'>) {
  const isExternal = typeof href === 'string' && /^https?:\/\//.test(href)
  const isInPageAnchor = typeof href === 'string' && href.startsWith('#')
  return (
    <a
      href={href}
      {...(isInPageAnchor
        ? {}
        : { target: '_blank', rel: isExternal ? 'noopener noreferrer' : 'noopener' })}
      className="text-blue-600 underline underline-offset-2 hover:text-blue-800 break-all"
    >
      {children}
    </a>
  )
}

function heading(Tag: 'h1' | 'h2' | 'h3' | 'h4', className: string) {
  const Heading = ({ children }: { children?: ReactNode }) => <Tag className={className}>{children}</Tag>
  Heading.displayName = `DocsHeading-${Tag}`
  return Heading
}

const COMPONENTS: Components = {
  h1: heading('h1', 'text-2xl font-bold text-gray-900 mt-2 mb-4 first:mt-0'),
  h2: heading('h2', 'text-lg font-semibold text-gray-900 mt-8 mb-3 pb-1 border-b border-gray-200 first:mt-0'),
  h3: heading('h3', 'text-base font-semibold text-gray-900 mt-6 mb-2 first:mt-0'),
  h4: heading('h4', 'text-sm font-semibold text-gray-800 mt-4 mb-2 first:mt-0'),
  p: ({ children }) => <p className="text-sm text-gray-700 leading-relaxed my-3">{children}</p>,
  a: MarkdownAnchor,
  strong: ({ children }) => <strong className="font-semibold text-gray-900">{children}</strong>,
  ul: ({ children }) => <ul className="list-disc pl-5 my-3 space-y-1.5 text-sm text-gray-700">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 my-3 space-y-1.5 text-sm text-gray-700">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed marker:text-gray-400">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-blue-200 bg-blue-50/50 rounded-r-md pl-4 pr-3 py-1 my-3 text-sm text-gray-600 [&>p]:my-2">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-6 border-gray-200" />,
  pre: ({ children }) => (
    <pre className="my-3 p-3 rounded-md bg-gray-50 border border-gray-200 overflow-x-auto text-xs font-mono text-gray-800 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit">
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="px-1 py-0.5 rounded bg-gray-100 text-xs font-mono text-gray-800">{children}</code>
  ),
  // 狭い画面では記事の左右パディング分だけ外側へはみ出させ（-mx / px で相殺）、
  // スクロール領域を画面幅いっぱいに広げる。テーブル自体には最小幅を与え、
  // 列が潰れて折り返す代わりに横スクロールで読ませる
  table: ({ children }) => (
    <div className="my-4 -mx-5 px-5 overflow-x-auto sm:mx-0 sm:px-0">
      <table className="min-w-[34rem] w-full text-sm border border-gray-200">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-gray-50">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-gray-200 last:border-b-0">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-1.5 text-left font-semibold text-gray-700">{children}</th>,
  td: ({ children }) => <td className="px-3 py-1.5 text-gray-700 align-top">{children}</td>,
  // スクリーンショットは public/docs/ 配下の同一オリジン静的ファイルを想定。
  // 寸法が画像ごとに異なり next/image の width/height 指定が運用負荷になるため <img> を使う
  // eslint-disable-next-line @next/next/no-img-element
  img: ({ src, alt }) => <img src={src} alt={alt ?? ''} className="my-3 max-w-full rounded-md border border-gray-200" />,
}

export type DocsMarkdownProps = {
  /** Markdown ソース（リポジトリ内の第一者コンテンツ） */
  source: string
  className?: string
}

export function DocsMarkdown({ source, className }: DocsMarkdownProps) {
  return (
    <div className={className} data-testid="docs-markdown">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
        {source}
      </ReactMarkdown>
    </div>
  )
}
