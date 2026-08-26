import { describe, it, expect } from 'vitest'
import { isExternalMarkdownUrl, sanitizeMarkdownUrl } from './markdown-url'

describe('sanitizeMarkdownUrl', () => {
  describe('許可する URL', () => {
    it.each([
      'https://example.com/runbook',
      'http://example.com',
      'https://example.com/path?q=1&r=2#anchor',
      'mailto:sre@example.com',
      'HTTPS://EXAMPLE.COM',
    ])('%s をそのまま返す', (url) => {
      expect(sanitizeMarkdownUrl(url)).toBe(url)
    })

    it('ルート相対リンクを許可する', () => {
      expect(sanitizeMarkdownUrl('/notes/abc123')).toBe('/notes/abc123')
    })

    it('同一ページ内のフラグメントを許可する（脚注のリンクで使われる）', () => {
      expect(sanitizeMarkdownUrl('#user-content-fn-1')).toBe('#user-content-fn-1')
    })
  })

  describe('危険なスキームを拒否する', () => {
    it.each([
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      '  javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.com/uuid',
    ])('%s を拒否する', (url) => {
      expect(sanitizeMarkdownUrl(url)).toBeNull()
    })

    it('制御文字で難読化した javascript: を拒否する', () => {
      expect(sanitizeMarkdownUrl('java\nscript:alert(1)')).toBeNull()
      expect(sanitizeMarkdownUrl('java\tscript:alert(1)')).toBeNull()
      expect(sanitizeMarkdownUrl('java\u0000script:alert(1)')).toBeNull()
      expect(sanitizeMarkdownUrl('jav\u000bascript:alert(1)')).toBeNull()
    })

    it('大文字小文字を混ぜた data: を拒否する', () => {
      expect(sanitizeMarkdownUrl('DaTa:text/html,<script>alert(1)</script>')).toBeNull()
    })
  })

  describe('リンクにしない URL', () => {
    it('空文字・空白のみを拒否する', () => {
      expect(sanitizeMarkdownUrl('')).toBeNull()
      expect(sanitizeMarkdownUrl('   ')).toBeNull()
    })

    it('プロトコル相対 URL を拒否する', () => {
      expect(sanitizeMarkdownUrl('//example.com/evil')).toBeNull()
    })

    it('ルート相対・フラグメント以外の相対 URL を拒否する', () => {
      expect(sanitizeMarkdownUrl('./foo')).toBeNull()
      expect(sanitizeMarkdownUrl('../foo')).toBeNull()
      expect(sanitizeMarkdownUrl('foo/bar')).toBeNull()
    })
  })
})

describe('isExternalMarkdownUrl', () => {
  it('絶対 URL は外部リンクと判定する', () => {
    expect(isExternalMarkdownUrl('https://example.com')).toBe(true)
    expect(isExternalMarkdownUrl('mailto:sre@example.com')).toBe(true)
  })

  it('ルート相対リンク・フラグメントは内部リンクと判定する', () => {
    expect(isExternalMarkdownUrl('/notes/abc123')).toBe(false)
    expect(isExternalMarkdownUrl('#user-content-fn-1')).toBe(false)
  })
})
