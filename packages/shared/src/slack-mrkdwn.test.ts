import { describe, it, expect } from 'vitest'
import { escapeSlackMrkdwn, slackInlineCode } from './slack-mrkdwn'

describe('escapeSlackMrkdwn', () => {
  it('Slack が制御文字として扱う & < > を置き換える', () => {
    expect(escapeSlackMrkdwn('a & b < c > d')).toBe('a &amp; b &lt; c &gt; d')
  })

  it.each([
    ['一斉メンション', '<!channel>', '&lt;!channel&gt;'],
    ['here メンション', '<!here>', '&lt;!here&gt;'],
    ['ユーザーへのメンション', '<@U012ABCDEF>', '&lt;@U012ABCDEF&gt;'],
    ['チャンネルへのリンク', '<#C012ABCDEF>', '&lt;#C012ABCDEF&gt;'],
    [
      '表示名を偽装したリンク',
      '<https://evil.example/login|社内ポータルはこちら>',
      '&lt;https://evil.example/login|社内ポータルはこちら&gt;',
    ],
    ['mailto リンク', '<mailto:a@example.com|連絡先>', '&lt;mailto:a@example.com|連絡先&gt;'],
  ])('%s を制御シーケンスとして解釈させない', (_label, input, expected) => {
    const escaped = escapeSlackMrkdwn(input)

    expect(escaped).toBe(expected)
    expect(escaped).not.toContain('<')
    expect(escaped).not.toContain('>')
  })

  it('すでにエスケープ済みに見える文字列も、書かれたとおりに表示されるよう & を置き換える', () => {
    // 置き換えないと、Slack が &lt; を < に戻して表示し、入力と表示が食い違う
    expect(escapeSlackMrkdwn('&lt;!channel&gt;')).toBe('&amp;lt;!channel&amp;gt;')
  })

  it('同じ文字が複数あってもすべて置き換える', () => {
    expect(escapeSlackMrkdwn('<<a>> && <b>')).toBe('&lt;&lt;a&gt;&gt; &amp;&amp; &lt;b&gt;')
  })

  it('制御文字を含まない文字列は変えない', () => {
    expect(escapeSlackMrkdwn('STRIPE_SECRET_KEY')).toBe('STRIPE_SECRET_KEY')
    expect(escapeSlackMrkdwn('my-org/my-repo（本番）')).toBe('my-org/my-repo（本番）')
    expect(escapeSlackMrkdwn('')).toBe('')
  })
})

describe('slackInlineCode', () => {
  it('バッククォートで囲む', () => {
    expect(slackInlineCode('STRIPE_SECRET_KEY')).toBe('`STRIPE_SECRET_KEY`')
  })

  it('制御シーケンスをエスケープする', () => {
    expect(slackInlineCode('<!channel>')).toBe('`&lt;!channel&gt;`')
  })

  it('バッククォートでコードの範囲を閉じさせない', () => {
    const code = slackInlineCode('key` *太字* <https://evil.example|ここ> `')

    // 囲みの 2 つ以外にバッククォートが残っていない
    expect(code.match(/`/g)).toHaveLength(2)
    expect(code.startsWith('`')).toBe(true)
    expect(code.endsWith('`')).toBe(true)
    expect(code).toBe("`key' *太字* &lt;https://evil.example|ここ&gt; '`")
  })

  it('改行でインラインコードを途中で終わらせない', () => {
    expect(slackInlineCode('line1\nline2\r\nline3')).toBe('`line1 line2 line3`')
  })
})
