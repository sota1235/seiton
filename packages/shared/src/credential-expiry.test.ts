import { describe, expect, it } from 'vitest'
import { getDeadlineState, parseIssuerExpiry, rotationNoticeDays } from './credential-expiry'

describe('rotationNoticeDays', () => {
  it.each([
    [365, 30],
    [90, 30],
    [30, 10],
    [7, 2],
    [1, 1],
  ])('間隔 %i 日なら %i 日前から知らせる', (period, expected) => {
    expect(rotationNoticeDays(period)).toBe(expected)
  })
})

describe('getDeadlineState', () => {
  const now = new Date('2026-12-01T00:00:00Z')

  it.each([
    ['2026-11-30T23:59:59Z', 'passed'],
    ['2026-12-01T00:00:00Z', 'passed'],
    ['2026-12-31T00:00:00Z', 'soon'],
    ['2026-12-31T00:00:01Z', 'ok'],
  ])('%s は %s', (deadline, expected) => {
    expect(getDeadlineState(new Date(deadline), 30, now)).toBe(expected)
  })
})

describe('parseIssuerExpiry', () => {
  it('日時の文字列を Date にする', () => {
    expect(parseIssuerExpiry('2027-01-01T00:00:00Z')).toEqual(new Date('2027-01-01T00:00:00Z'))
  })

  it.each([['9999-12-31T23:59:59Z'], [null], [undefined], [''], ['invalid']])('%s は期限なしとして扱う', (value) => {
    expect(parseIssuerExpiry(value)).toBeNull()
  })
})
