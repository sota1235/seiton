import { describe, it, expect } from 'vitest'
import { formatDuration, formatTrigger } from './scan-log-format'

describe('formatDuration', () => {
  it('1 分未満は秒のみで表示する', () => {
    expect(formatDuration('2026-08-22T00:00:00Z', '2026-08-22T00:00:45Z')).toBe('45秒')
  })

  it('1 分以上は分と秒で表示する', () => {
    expect(formatDuration('2026-08-22T00:00:00Z', '2026-08-22T00:01:23Z')).toBe('1分23秒')
  })

  it('finishedAt がない場合は - を返す', () => {
    expect(formatDuration('2026-08-22T00:00:00Z', null)).toBe('-')
  })

  it('finishedAt が startedAt より前の場合は - を返す', () => {
    expect(formatDuration('2026-08-22T00:01:00Z', '2026-08-22T00:00:00Z')).toBe('-')
  })
})

describe('formatTrigger', () => {
  it('手動実行はユーザー名付きで表示する', () => {
    expect(formatTrigger({ trigger: 'manual', triggeredByName: '山田 太郎' })).toBe('手動（山田 太郎）')
  })

  it('実行ユーザーが不明（削除済み等）の手動実行はユーザー名なしで表示する', () => {
    expect(formatTrigger({ trigger: 'manual', triggeredByName: null })).toBe('手動')
  })

  it('スケジュール実行はスケジュールと表示する', () => {
    expect(formatTrigger({ trigger: 'scheduled', triggeredByName: null })).toBe('スケジュール')
  })

  it('記録開始前の旧データ（trigger なし）は - を返す', () => {
    expect(formatTrigger({ trigger: null, triggeredByName: null })).toBe('-')
  })
})
