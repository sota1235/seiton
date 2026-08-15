import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MarkdownContent } from './markdown-content'

function render(source: string): string {
  return renderToStaticMarkup(<MarkdownContent source={source} />)
}

describe('MarkdownContent', () => {
  describe('Markdown 記法の描画', () => {
    it('見出しは h4 以下へずらして描画する（セクション見出し h3 の配下にあるため）', () => {
      const html = render('# 概要\n## 影響範囲')
      expect(html).toContain('<h4')
      expect(html).toContain('概要')
      expect(html).toContain('影響範囲')
      expect(html).not.toContain('<h1')
      expect(html).not.toContain('<h3')
    })

    it('リスト・強調・コードを描画する', () => {
      const html = render('- **重要** な `KEY`\n- 2 番目')
      expect(html).toContain('<ul')
      expect(html).toContain('<strong')
      expect(html).toContain('<code')
      expect(html).toContain('2 番目')
    })

    it('単一の改行を <br> として描画する（Markdown 化前に書かれたメモが 1 行に潰れないように）', () => {
      const html = render('1行目\n2行目\n3行目')
      expect(html.match(/<br\s*\/?>/g)).toHaveLength(2)
    })

    it('空行で区切った箇所は別々の段落にする', () => {
      const html = render('1段落目\n\n2段落目')
      expect(html.match(/<p /g)).toHaveLength(2)
    })

    it('脚注は日本語見出しと同一ページ内リンクで描画する', () => {
      const html = render('本文[^1]\n\n[^1]: 注釈です')
      expect(html).toContain('脚注')
      expect(html).not.toContain('Footnotes')
      // 参照リンク・戻りリンクがどちらもリンクとして機能する
      expect(html).toContain('href="#user-content-fn-1"')
      expect(html).toContain('href="#user-content-fnref-1"')
      // 同一ページ内なので別タブでは開かない
      expect(html).not.toContain('target="_blank"')
    })

    it('コードブロックを pre で描画する', () => {
      const html = render('```sh\naws iam delete-access-key\n```')
      expect(html).toContain('<pre')
      expect(html).toContain('aws iam delete-access-key')
    })

    it('GFM のテーブル・打ち消し線・タスクリストを描画する', () => {
      const html = render(
        '| キー | 用途 |\n| --- | --- |\n| A | B |\n\n~~廃止~~\n\n- [x] 完了\n- [ ] 未着手',
      )
      expect(html).toContain('<table')
      expect(html).toContain('<del')
      expect(html).toContain('type="checkbox"')
    })

    it('タスクリストのチェックボックスは常に読み取り専用にする', () => {
      const html = render('- [x] 完了')
      expect(html).toContain('disabled')
    })
  })

  describe('XSS 対策', () => {
    it('生の script タグを実行可能な要素として描画しない', () => {
      const html = render('<script>alert(1)</script>')
      expect(html).not.toContain('<script')
      // 消えるのではなく、書いた通りの文字列として見える
      expect(html).toContain('&lt;script&gt;')
    })

    it('生 HTML の img は要素にならず、エスケープした文字列として描画する', () => {
      const html = render('<img src=x onerror="alert(1)">')
      expect(html).not.toContain('<img')
      expect(html).toContain('&lt;img src=x onerror=')
    })

    it('iframe / style / svg を描画しない', () => {
      const html = render('<iframe src="https://evil.example"></iframe>\n\n<style>body{display:none}</style>')
      expect(html).not.toContain('<iframe')
      expect(html).not.toContain('<style')
    })

    it('javascript: リンクはリンクにせずテキストとして描画する', () => {
      const html = render('[クリック](javascript:alert(1))')
      expect(html).not.toContain('<a')
      expect(html).not.toContain('javascript:')
      expect(html).toContain('クリック')
    })

    it('data: URL のリンクを拒否する', () => {
      const html = render('[開く](data:text/html,<script>alert(1)</script>)')
      expect(html).not.toContain('<a')
      expect(html).not.toContain('data:text/html')
    })

    it('Markdown 画像は外部リクエストを起こさず代替表示にする', () => {
      const html = render('![トラッカー](https://evil.example/pixel.png)')
      expect(html).not.toContain('<img')
      expect(html).not.toContain('evil.example')
      expect(html).toContain('画像は表示されません')
    })

    it('外部リンクには target と rel を付ける', () => {
      const html = render('[Runbook](https://example.com/runbook)')
      expect(html).toContain('href="https://example.com/runbook"')
      expect(html).toContain('target="_blank"')
      expect(html).toContain('rel="noopener noreferrer nofollow"')
    })

    it('ルート相対リンクは同一タブで開く', () => {
      const html = render('[関連ノート](/notes/abc123)')
      expect(html).toContain('href="/notes/abc123"')
      expect(html).not.toContain('target="_blank"')
    })

    it('GFM の自動リンクもスキーム検証を通す', () => {
      const html = render('https://example.com/runbook')
      expect(html).toContain('href="https://example.com/runbook"')
      expect(html).toContain('rel="noopener noreferrer nofollow"')
    })

    it('本文中の特殊文字はエスケープして描画する', () => {
      const html = render('a > b & c < d "e"')
      expect(html).not.toContain('a > b')
      expect(html).toContain('&gt;')
      expect(html).toContain('&amp;')
    })
  })
})
