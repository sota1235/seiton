import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { InlineCodeText, splitInlineCode } from './inline-code-text'

describe('splitInlineCode', () => {
  it('バッククオート区切りをコードセグメントに分解する', () => {
    expect(splitInlineCode('削除する（gcloud なら `keys delete`）。')).toEqual([
      { code: false, text: '削除する（gcloud なら ' },
      { code: true, text: 'keys delete' },
      { code: false, text: '）。' },
    ])
  })

  it('複数のコードセグメントを扱える', () => {
    expect(splitInlineCode('`a` と `b`')).toEqual([
      { code: true, text: 'a' },
      { code: false, text: ' と ' },
      { code: true, text: 'b' },
    ])
  })

  it('バッククオートがなければ全体を平文として返す', () => {
    expect(splitInlineCode('平文のみ')).toEqual([{ code: false, text: '平文のみ' }])
  })

  it('対になっていないバッククオートは解釈せず平文のまま返す', () => {
    expect(splitInlineCode('壊れた `テキスト')).toEqual([{ code: false, text: '壊れた `テキスト' }])
  })
})

describe('InlineCodeText', () => {
  it('コードセグメントを <code> として描画する', () => {
    const html = renderToStaticMarkup(
      <InlineCodeText text="CLI なら `aws iam delete-access-key` を使う" />,
    )
    expect(html).toContain('<code')
    expect(html).toContain('aws iam delete-access-key')
    expect(html).not.toContain('`')
  })

  it('不均衡なバッククオートはそのまま表示する', () => {
    const html = renderToStaticMarkup(<InlineCodeText text="壊れた `テキスト" />)
    expect(html).not.toContain('<code')
    expect(html).toContain('壊れた `テキスト')
  })
})
