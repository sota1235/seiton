import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  type DocMeta,
  getDoc,
  groupDocsBySection,
  isValidDocSlug,
  listDocs,
  listDocsNavSections,
  parseFrontmatter,
} from './docs'

describe('parseFrontmatter', () => {
  it('frontmatter の key: value を取り出し、本文から取り除く', () => {
    const source = '---\ntitle: テスト\ndescription: 説明文\norder: 2\n---\n# 本文\n'
    const { attributes, body } = parseFrontmatter(source)
    expect(attributes).toEqual({ title: 'テスト', description: '説明文', order: '2' })
    expect(body).toBe('# 本文\n')
  })

  it('値を囲む引用符を取り除く', () => {
    const { attributes } = parseFrontmatter('---\ntitle: "引用: 符付き"\n---\n本文')
    expect(attributes['title']).toBe('引用: 符付き')
  })

  it('frontmatter がない場合は全体を本文として返す', () => {
    const { attributes, body } = parseFrontmatter('# 見出しだけ\n')
    expect(attributes).toEqual({})
    expect(body).toBe('# 見出しだけ\n')
  })

  it('CRLF 改行でもパースできる', () => {
    const { attributes, body } = parseFrontmatter('---\r\ntitle: win\r\n---\r\n本文')
    expect(attributes['title']).toBe('win')
    expect(body).toBe('本文')
  })
})

describe('isValidDocSlug', () => {
  it('小文字英数字とハイフンのセグメントを許可する', () => {
    expect(isValidDocSlug(['integrations', 'github'])).toBe(true)
    expect(isValidDocSlug(['integrations', 'google-cloud'])).toBe(true)
  })

  it('パストラバーサルにつながる値を拒否する', () => {
    expect(isValidDocSlug(['..'])).toBe(false)
    expect(isValidDocSlug(['integrations', '../secrets'])).toBe(false)
    expect(isValidDocSlug(['integrations/github'])).toBe(false)
    expect(isValidDocSlug([''])).toBe(false)
    expect(isValidDocSlug([])).toBe(false)
  })

  it('大文字や記号を含むセグメントを拒否する', () => {
    expect(isValidDocSlug(['GitHub'])).toBe(false)
    expect(isValidDocSlug(['a_b'])).toBe(false)
    expect(isValidDocSlug(['-a'])).toBe(false)
  })
})

// listDocs / getDoc はリポジトリにコミット済みの実コンテンツに対して検証する
// （vitest の cwd は apps/web のため content/docs/ がそのまま読める）
describe('listDocs', () => {
  it('コミット済みの全ドキュメントを返し、title と description が設定されている', () => {
    const docs = listDocs()
    const slugs = docs.map((d) => d.slug)
    expect(slugs).toEqual(
      expect.arrayContaining([
        'integrations/github',
        'integrations/google-cloud',
        'integrations/disconnect',
        'settings/services',
        'inventory/manual-registration',
      ]),
    )
    for (const doc of docs) {
      // title 未設定だと slug がそのまま入る（toDocMeta のフォールバック）
      expect(doc.title).not.toBe(doc.slug)
      expect(doc.description).not.toBe('')
    }
  })

  it('セクション定義順（integrations → settings → inventory）に並ぶ', () => {
    const sectionOf = (slug: string) => slug.split('/')[0]
    const sections = listDocs().map((d) => sectionOf(d.slug))
    const firstIndexOf = (key: string) => sections.indexOf(key)
    expect(firstIndexOf('integrations')).toBeLessThan(firstIndexOf('settings'))
    expect(firstIndexOf('settings')).toBeLessThan(firstIndexOf('inventory'))
  })
})

describe('groupDocsBySection', () => {
  const doc = (slug: string, order = 1): DocMeta => ({
    slug,
    title: `title of ${slug}`,
    description: '',
    order,
  })

  it('DOC_SECTIONS の定義順にグルーピングする', () => {
    const groups = groupDocsBySection([
      doc('inventory/manual-registration'),
      doc('settings/services'),
      doc('integrations/github'),
    ])
    expect(groups.map((g) => g.title)).toEqual(['インテグレーション', '設定', 'インベントリ'])
    expect(groups[0]?.docs.map((d) => d.slug)).toEqual(['integrations/github'])
  })

  it('未登録ディレクトリのドキュメントは「その他」に回し、一覧から漏らさない', () => {
    const groups = groupDocsBySection([doc('integrations/github'), doc('unknown-dir/page')])
    expect(groups.map((g) => g.title)).toEqual(['インテグレーション', 'その他'])
    expect(groups[1]?.docs.map((d) => d.slug)).toEqual(['unknown-dir/page'])
  })

  it('ドキュメントが存在しないセクションは出力しない', () => {
    const groups = groupDocsBySection([doc('settings/services')])
    expect(groups.map((g) => g.title)).toEqual(['設定'])
  })

  it('空の入力では空配列を返す', () => {
    expect(groupDocsBySection([])).toEqual([])
  })
})

describe('listDocsNavSections', () => {
  it('全ドキュメントを href / label のナビ用の形に射影する', () => {
    const sections = listDocsNavSections()
    const items = sections.flatMap((section) => section.items)
    expect(items.length).toBe(listDocs().length)
    for (const item of items) {
      expect(item.href).toMatch(/^\/docs\/[a-z0-9/-]+$/)
      expect(item.label).not.toBe('')
    }
    // 一覧ページのリンク先と同じ URL 規則（/docs/{slug}）であること
    expect(items.map((i) => i.href)).toContain('/docs/integrations/github')
  })
})

describe('getDoc', () => {
  it('slug からドキュメント本文を取得できる', () => {
    const doc = getDoc(['integrations', 'github'])
    expect(doc).not.toBeNull()
    expect(doc?.title).toContain('GitHub')
    // frontmatter は本文から取り除かれている
    expect(doc?.body).not.toContain('---\ntitle:')
    expect(doc?.body.length).toBeGreaterThan(0)
  })

  it('存在しない slug は null を返す', () => {
    expect(getDoc(['integrations', 'no-such-doc'])).toBeNull()
  })

  it('不正な slug は null を返す（ファイルアクセスしない）', () => {
    expect(getDoc(['..', '..', 'package'])).toBeNull()
  })
})

describe('画面からドキュメントへのリンク', () => {
  // ダイアログごとの E2E は 1 本（GitHub）に絞っているため、ほかのリンク先の有無はここでまとめて確かめる
  const srcDir = path.resolve(__dirname, '..')
  const slugs = new Set(
    fs
      .readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && !/\.(test|stories)\.tsx$/.test(file))
      .flatMap((file) =>
        // slug={条件 ? 'a/b' : 'c/d'} のように選ぶ書き方も拾う
        [...fs.readFileSync(path.join(srcDir, file), 'utf8').matchAll(/<DocsLink\s+slug=("[^"]+"|\{[^}]+\})/g)].flatMap(
          (m) => [...m[1]!.matchAll(/["']([\w-]+\/[\w-]+)["']/g)].map((slug) => slug[1]!),
        ),
      ),
  )

  it('リンクを読み取れている', () => {
    expect([...slugs]).toEqual(expect.arrayContaining(['integrations/aws', 'settings/api-tokens', 'integrations/github-issues']))
  })

  it.each([...slugs])('%s がある', async (slug) => {
    expect(await getDoc(slug.split('/'))).not.toBeNull()
  })
})
