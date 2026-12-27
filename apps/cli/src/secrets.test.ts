import { describe, expect, it } from 'vitest'
import { assertNoSecret } from './secrets'

describe('assertNoSecret', () => {
  it('項目名だけを伝え、値はエラーに含めない', () => {
    // 本物の値と間違われないよう、実行時に組み立てる
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`
    let message = ''
    try {
      assertNoSecret('purpose', `値は${secret}です`)
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain('purpose contains')
    expect(message).not.toContain(secret)
  })

  it('値がなければ何もしない', () => {
    expect(() => assertNoSecret('purpose', '末尾は ab12')).not.toThrow()
  })
})
