import { describe, expect, it } from 'vitest'
import { isLeakIdentifier, isLeakRepository, normalizeLeakRepository } from './leak'

describe('isLeakIdentifier', () => {
  it('公開の識別子だけを受け付ける', () => {
    expect(isLeakIdentifier('aws_access_key', `AKIA${'A'.repeat(16)}`)).toBe(true)
    expect(isLeakIdentifier('gcp_service_account_key', 'a1'.repeat(20))).toBe(true)
  })

  it.each([
    ['一時的な認証情報', 'aws_access_key', `ASIA${'A'.repeat(16)}`],
    ['Secret Access Key の形', 'aws_access_key', 'a/B+'.repeat(10)],
    ['前後に余分な文字', 'aws_access_key', `AKIA${'A'.repeat(16)}\n`],
    ['大文字の 16 進数', 'gcp_service_account_key', 'A1'.repeat(20)],
    ['別の種類の ID', 'gcp_service_account_key', `AKIA${'A'.repeat(16)}`],
  ] as const)('%s は受け付けない', (_name, kind, value) => {
    expect(isLeakIdentifier(kind, value)).toBe(false)
  })
})

describe('isLeakRepository', () => {
  it.each(['owner/repo', 'group/sub/repo.js', '.github/.github'])('%s を受け付ける', (value) => {
    expect(isLeakRepository(value)).toBe(true)
  })

  it.each([
    'repo',
    'https://github.com/owner/repo',
    'user:token@github.com/owner/repo',
    '../repo',
    'owner/..',
    'owner/../repo',
    'owner/repo/',
    `owner/${'a'.repeat(200)}`,
  ])('%s は受け付けない', (value) => {
    expect(isLeakRepository(value)).toBe(false)
  })
})

it('normalizeLeakRepository は、表記の違いを揃える', () => {
  expect(normalizeLeakRepository('Owner/Repo.git')).toBe('owner/repo')
  expect(normalizeLeakRepository('owner/repo')).toBe('owner/repo')
})
