import { describe, it, expect } from 'vitest'
import { slackUserIdSchema } from './schemas'

describe('slackUserIdSchema', () => {
  it.each(['U012ABCDEF', 'U67890', 'W012ABCDEF', 'U02', `U${'A'.repeat(49)}`])(
    'ユーザー ID（%s）を通す',
    (value) => {
      expect(slackUserIdSchema.safeParse(value).success).toBe(true)
    },
  )

  it.each([
    ['パブリックチャンネルの ID', 'C012ABCDEF'],
    ['プライベートチャンネルの ID', 'G012ABCDEF'],
    ['DM の ID', 'D012ABCDEF'],
    ['チャンネル名', '#general'],
    ['チャンネル名（# なし）', 'general'],
    ['ユーザー名', '@alice'],
    ['小文字', 'u012abcdef'],
    ['前後の空白', ' U012ABCDEF'],
    ['改行で続けた 2 つ目の値', 'U012ABCDEF\n#general'],
    ['末尾の改行', 'U012ABCDEF\n'],
    ['区切り文字を含む値', 'U012ABCDEF,C012ABCDEF'],
    ['空文字', ''],
    ['接頭辞だけ', 'U'],
    ['DB カラムの上限（50 文字）を超える値', `U${'A'.repeat(50)}`],
  ])('%s は通さない', (_label, value) => {
    expect(slackUserIdSchema.safeParse(value).success).toBe(false)
  })

  it.each([null, undefined, 123, {}, ['U012ABCDEF']])('文字列以外（%s）は通さない', (value) => {
    expect(slackUserIdSchema.safeParse(value).success).toBe(false)
  })
})
