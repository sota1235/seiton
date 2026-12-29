import { describe, expect, it } from 'vitest'
import { resolveWebUrl } from './slack'

describe('resolveWebUrl', () => {
  it.each([
    ['https://seiton.example.com/api/auth', 'https://seiton.example.com'],
    ['http://localhost:3000', 'http://localhost:3000'],
    ['javascript:alert(1)', null],
    ['invalid', null],
    [undefined, null],
  ])('%s → %s', (value, expected) => {
    expect(resolveWebUrl(value)).toBe(expected)
  })
})
