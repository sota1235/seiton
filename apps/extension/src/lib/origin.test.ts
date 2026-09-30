import { describe, it, expect } from 'vitest'
import { normalizeBaseUrl, originPatternFor, InvalidBaseUrlError } from './origin'

describe('normalizeBaseUrl', () => {
  it.each([
    ['http://localhost:3000', 'http://localhost:3000'],
    ['http://localhost:3000/', 'http://localhost:3000'],
    ['  https://seiton-web-staging-abc.a.run.app/  ', 'https://seiton-web-staging-abc.a.run.app'],
    ['https://seiton.example.com/inbox?x=1#y', 'https://seiton.example.com'],
    ['HTTPS://Seiton.Example.com', 'https://seiton.example.com'],
    ['https://seiton.example.com:443', 'https://seiton.example.com'],
    ['http://127.0.0.1:3000/', 'http://127.0.0.1:3000'],
  ])('%j → %j', (input, expected) => {
    expect(normalizeBaseUrl(input)).toBe(expected)
  })

  it.each([
    [''],
    ['   '],
    ['seiton.example.com'],
    ['ftp://seiton.example.com'],
    ['chrome-extension://abc'],
    ['javascript:alert(1)'],
    // 平文 http は manifest の optional_host_permissions が localhost / 127.0.0.1 しか宣言していない
    ['http://192.168.1.10:3000'],
    ['http://seiton.internal'],
  ])('%j は InvalidBaseUrlError', (input) => {
    expect(() => normalizeBaseUrl(input)).toThrow(InvalidBaseUrlError)
  })
})

describe('originPatternFor', () => {
  it('Origin 配下すべてにマッチするパターンを返す', () => {
    expect(originPatternFor('https://seiton.example.com/some/path')).toBe('https://seiton.example.com/*')
    expect(originPatternFor('http://localhost:3000')).toBe('http://localhost:3000/*')
  })
})
