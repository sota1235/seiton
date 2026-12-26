import fs from 'node:fs'
import path from 'node:path'
import { cache } from 'react'

/**
 * ユーザー向けドキュメント（apps/web/content/docs/ 配下の Markdown）の読み込み。
 *
 * ホスティング方針は docs/specs/spec-user-docs.md を参照。コンテンツはリポジトリに
 * コミットされた第一者コンテンツで、ビルド時（generateStaticParams）に確定する。
 * slug は UI からリンクされる契約のため、リネイム時は next.config.ts の
 * redirects を必ず追加すること。
 */

export type DocMeta = {
  /** URL パス（例: 'integrations/github'） */
  slug: string
  title: string
  description: string
  /** セクション内の表示順（frontmatter の order。未指定は末尾） */
  order: number
}

export type Doc = DocMeta & {
  /** frontmatter を除いた Markdown 本文 */
  body: string
}

/** ドキュメント一覧ページのセクション定義（配列順に表示する） */
export const DOC_SECTIONS = [
  { key: 'integrations', title: 'インテグレーション' },
  { key: 'settings', title: '設定' },
  { key: 'inventory', title: 'インベントリ' },
  { key: 'cli', title: 'CLI' },
] as const

/** その他: DOC_SECTIONS に未登録のディレクトリに置かれたドキュメントの受け皿 */
const FALLBACK_SECTION_TITLE = 'その他'

export type DocSectionGroup = { title: string; docs: DocMeta[] }

/**
 * ドキュメントを DOC_SECTIONS の順にグルーピングする。
 * どのセクションにも属さないものは「その他」へ回し、一覧から漏れないようにする
 * （新しいディレクトリを追加したときに、ページは生成されるのに一覧に出ない
 * という気づきにくい状態を避ける）。一覧ページとサイドバーの目次で共用する。
 */
export function groupDocsBySection(docs: DocMeta[]): DocSectionGroup[] {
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

// standalone ビルドの実行時も server.js が process.chdir で apps/web を向くため、
// ビルド時・実行時ともに cwd 起点で解決できる
const DOCS_DIR = path.join(process.cwd(), 'content', 'docs')

// slug の 1 セグメントとして許可する形式。パス区切りや `..` を含む値を
// ファイルパスへ連結しないための allowlist 判定でもある
const SLUG_SEGMENT_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function isValidDocSlug(segments: string[]): boolean {
  return segments.length > 0 && segments.every((s) => SLUG_SEGMENT_PATTERN.test(s))
}

export type Frontmatter = {
  attributes: Record<string, string>
  body: string
}

/**
 * Markdown 冒頭の frontmatter（`---` 区切りの `key: value` 行）を取り出す。
 * 対象はリポジトリ内のドキュメントのみで書式を統制できるため、
 * YAML パーサは導入せず単純な行分解で扱う。
 */
export function parseFrontmatter(source: string): Frontmatter {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match || match[1] === undefined) return { attributes: {}, body: source }

  const attributes: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(':')
    if (separator === -1) continue
    const key = line.slice(0, separator).trim()
    // 値を囲む引用符は任意（YAML 風の表記も受け付ける）
    const value = line.slice(separator + 1).trim().replace(/^["'](.*)["']$/, '$1')
    if (key) attributes[key] = value
  }
  return { attributes, body: source.slice(match[0].length) }
}

function toDocMeta(slug: string, source: string): DocMeta {
  const { attributes } = parseFrontmatter(source)
  const order = Number(attributes['order'])
  return {
    slug,
    // title 未指定はコンテンツの書き忘れ。ページが無題になるより slug で気づけるようにする
    title: attributes['title'] ?? slug,
    description: attributes['description'] ?? '',
    order: Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER,
  }
}

function collectMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) return collectMarkdownFiles(fullPath)
    return entry.isFile() && entry.name.endsWith('.md') ? [fullPath] : []
  })
}

/**
 * すべてのドキュメントのメタ情報を、セクション定義順 → order → slug 順で返す。
 * layout・一覧ページ・generateStaticParams が同一レンダー内で複数回呼ぶため、
 * React cache でファイル走査を 1 回にまとめる（リクエスト単位のメモ化なので
 * dev での Markdown 編集は次のリクエストに反映される）
 */
export const listDocs = cache((): DocMeta[] => {
  const sectionIndex = (slug: string) => {
    const index = DOC_SECTIONS.findIndex((s) => slug.startsWith(`${s.key}/`))
    return index === -1 ? DOC_SECTIONS.length : index
  }

  return collectMarkdownFiles(DOCS_DIR)
    .map((filePath) => {
      const slug = path.relative(DOCS_DIR, filePath).replace(/\.md$/, '').split(path.sep).join('/')
      return toDocMeta(slug, fs.readFileSync(filePath, 'utf8'))
    })
    .sort(
      (a, b) =>
        sectionIndex(a.slug) - sectionIndex(b.slug) ||
        a.order - b.order ||
        a.slug.localeCompare(b.slug),
    )
})

/** サイドバー目次（DocsNav）に渡すナビ専用の形。表示に使う値だけをクライアントへ渡す */
export type DocsNavSection = {
  title: string
  items: { href: string; label: string }[]
}

/** サイドバー目次用のセクション一覧。URL の組み立てはここ（サーバー側）に集約する */
export function listDocsNavSections(): DocsNavSection[] {
  return groupDocsBySection(listDocs()).map((section) => ({
    title: section.title,
    items: section.docs.map((doc) => ({ href: `/docs/${doc.slug}`, label: doc.title })),
  }))
}

// cache は引数を Object.is で比較するため、配列ではなく slug 文字列をキーにする
// （generateMetadata とページ本体が同じ slug で呼んでも 1 回の読み込みで済む）
const loadDoc = cache((slugPath: string): Doc | null => {
  const filePath = path.join(DOCS_DIR, ...slugPath.split('/')) + '.md'
  if (!fs.existsSync(filePath)) return null

  const source = fs.readFileSync(filePath, 'utf8')
  const { body } = parseFrontmatter(source)
  return { ...toDocMeta(slugPath, source), body }
})

/** slug（セグメント配列）からドキュメントを取得する。存在しない・不正な slug は null */
export function getDoc(segments: string[]): Doc | null {
  if (!isValidDocSlug(segments)) return null
  return loadDoc(segments.join('/'))
}
