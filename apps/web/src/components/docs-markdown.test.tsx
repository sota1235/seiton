import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DocsMarkdown } from './docs-markdown'

function render(source: string): string {
  return renderToStaticMarkup(<DocsMarkdown source={source} />)
}

describe('DocsMarkdown', () => {
  describe('リンク', () => {
    it('外部リンクを新しいタブで開き、Referer を送らない', () => {
      const html = render('[GitHub Apps](https://github.com/settings/apps)')
      expect(html).toContain('target="_blank"')
      expect(html).toContain('rel="noopener noreferrer"')
    })

    it('ドキュメント間の相互参照も新しいタブで開く（読んでいる手順から離脱させない）', () => {
      const html = render('[サービス設定](/docs/settings/services)')
      expect(html).toContain('href="/docs/settings/services"')
      expect(html).toContain('target="_blank"')
      // 同一オリジンのため Referer は落とさない
      expect(html).toContain('rel="noopener"')
      expect(html).not.toContain('noreferrer')
    })

    it('ページ内アンカーは同一タブのままにする（同じページが二重に開かないように）', () => {
      const html = render('[権限の設定へ](#権限を設定する)')
      expect(html).toContain('href="#')
      expect(html).not.toContain('target="_blank"')
    })
  })

  describe('Note 用レンダラとの差分（第一者コンテンツ向けの緩和）', () => {
    it('画像を描画する（MarkdownContent は代替テキストのみ）', () => {
      const html = render('![設定画面](/docs/screenshot.png)')
      expect(html).toContain('<img')
      expect(html).toContain('src="/docs/screenshot.png"')
      expect(html).toContain('alt="設定画面"')
    })

    it('見出しを降格せず h1〜h3 のまま描画する', () => {
      const html = render('# タイトル\n## 節\n### 項')
      expect(html).toContain('<h1')
      expect(html).toContain('<h2')
      expect(html).toContain('<h3')
    })
  })
})
