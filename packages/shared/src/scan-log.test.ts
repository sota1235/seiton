import { describe, it, expect } from 'vitest'
import {
  resolveScanLogDisplayStatus,
  SCAN_LOG_RUNNING_TIMEOUT_MS,
} from './scan-log'

describe('resolveScanLogDisplayStatus', () => {
  const startedAt = new Date('2026-08-22T00:00:00Z')
  const startedMs = startedAt.getTime()

  it('確定済みステータスはそのまま返す', () => {
    for (const status of ['success', 'partial', 'failed', 'interrupted'] as const) {
      expect(resolveScanLogDisplayStatus(status, startedAt)).toBe(status)
    }
  })

  it('running はタイムアウト以内なら running のまま', () => {
    const now = startedMs + SCAN_LOG_RUNNING_TIMEOUT_MS
    expect(resolveScanLogDisplayStatus('running', startedAt, now)).toBe('running')
  })

  it('running はタイムアウトを超えると interrupted になる', () => {
    const now = startedMs + SCAN_LOG_RUNNING_TIMEOUT_MS + 1
    expect(resolveScanLogDisplayStatus('running', startedAt, now)).toBe('interrupted')
  })

  it('startedAt は ISO 文字列でも受け付ける', () => {
    const now = startedMs + SCAN_LOG_RUNNING_TIMEOUT_MS + 1
    expect(resolveScanLogDisplayStatus('running', startedAt.toISOString(), now)).toBe('interrupted')
  })

  it('未知のステータスは failed として表示する（成功に見せない）', () => {
    expect(resolveScanLogDisplayStatus('bogus', startedAt)).toBe('failed')
  })
})
