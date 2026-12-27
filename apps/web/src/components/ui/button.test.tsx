import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button, IconButton, buttonClass } from './button'

describe('Button', () => {
  it('既定ではフォームを送信しない', () => {
    expect(renderToStaticMarkup(<Button>編集</Button>)).toContain('type="button"')
    expect(renderToStaticMarkup(<Button type="submit">保存する</Button>)).toContain('type="submit"')
  })

  it('処理中は押せなくし、処理中のラベルを出す', () => {
    const html = renderToStaticMarkup(
      <Button busy busyLabel="作成中..." icon={<i data-icon />}>
        作成する
      </Button>,
    )
    expect(html).toContain('disabled=""')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('作成中...')
    expect(html).not.toContain('作成する')
    expect(html).not.toContain('data-icon')
  })

  it('処理中のラベルがなければ、通常のラベルのままにする', () => {
    expect(renderToStaticMarkup(<Button busy>作成する</Button>)).toContain('作成する')
  })
})

it('IconButton は操作の名前を読み上げられるようにする', () => {
  expect(renderToStaticMarkup(<IconButton label="閉じる" icon={<i />} />)).toContain('aria-label="閉じる"')
})

it('buttonClass は className で上書きできる', () => {
  const classes = buttonClass({ size: 'md', className: 'px-2' }).split(' ')
  expect(classes).toContain('px-2')
  expect(classes).not.toContain('px-4')
})
