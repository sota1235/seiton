import { describe, it, expect } from 'vitest'
import { encodeScanLogCursor, decodeScanLogCursor } from './scan-log-cursor'

describe('scan-log-cursor', () => {
  it('エンコードした値をデコードすると元のカーソルに戻る', () => {
    const cursor = { startedAt: new Date('2026-08-22T01:23:45.000Z'), id: 'log-1' }

    const encoded = encodeScanLogCursor(cursor)
    expect(decodeScanLogCursor(encoded)).toEqual(cursor)
  })

  it('base64url でない文字列は null を返す', () => {
    expect(decodeScanLogCursor('not-a-cursor!!')).toBeNull()
  })

  it('JSON だが形式が異なる場合は null を返す', () => {
    const encoded = Buffer.from(JSON.stringify({ foo: 'bar' })).toString('base64url')
    expect(decodeScanLogCursor(encoded)).toBeNull()
  })

  it('日時として不正な場合は null を返す', () => {
    const encoded = Buffer.from(JSON.stringify({ s: 'invalid-date', i: 'log-1' })).toString('base64url')
    expect(decodeScanLogCursor(encoded)).toBeNull()
  })

  it('id が長すぎる場合は null を返す', () => {
    const encoded = Buffer.from(
      JSON.stringify({ s: '2026-08-22T00:00:00.000Z', i: 'a'.repeat(37) }),
    ).toString('base64url')
    expect(decodeScanLogCursor(encoded)).toBeNull()
  })
})
