import { describe, expect, it } from 'vitest'
import {
  SCAN_COMPLETION_TIMEOUT_MS,
  resolveScanCompletion,
  type ScanSnapshot,
} from './scan-completion'

const startedAt = Date.parse('2026-09-02T00:00:00Z')
const snapshot: ScanSnapshot = {
  updatedAtMs: Date.parse('2026-09-01T00:00:00Z'),
  lastScannedAtMs: Date.parse('2026-08-31T00:00:00Z'),
  startedAtMs: startedAt,
}

describe('resolveScanCompletion', () => {
  it('updatedAt が変わっていなければ待ち続ける', () => {
    expect(
      resolveScanCompletion(
        snapshot,
        { updatedAt: '2026-09-01T00:00:00Z', lastScannedAt: '2026-08-31T00:00:00Z', lastError: null },
        startedAt + 3000,
      ),
    ).toEqual({ state: 'pending' })
  })

  it('updatedAt と lastScannedAt が両方進んでいれば成功', () => {
    expect(
      resolveScanCompletion(
        snapshot,
        { updatedAt: '2026-09-02T00:01:00Z', lastScannedAt: '2026-09-02T00:01:00Z', lastError: null },
        startedAt + 60_000,
      ),
    ).toEqual({ state: 'success' })
  })

  it('updatedAt だけ進んで lastScannedAt が変わっていなければ失敗として lastError を返す', () => {
    expect(
      resolveScanCompletion(
        snapshot,
        { updatedAt: '2026-09-02T00:01:00Z', lastScannedAt: '2026-08-31T00:00:00Z', lastError: 'Rate limit exceeded' },
        startedAt + 60_000,
      ),
    ).toEqual({ state: 'failed', message: 'Rate limit exceeded' })
  })

  it('失敗時に lastError が無ければ既定のメッセージになる', () => {
    expect(
      resolveScanCompletion(
        { ...snapshot, lastScannedAtMs: null },
        { updatedAt: '2026-09-02T00:01:00Z', lastScannedAt: null, lastError: null },
        startedAt + 60_000,
      ),
    ).toEqual({ state: 'failed', message: 'スキャンに失敗しました' })
  })

  it('未スキャンの接続が初めて完走した場合は成功', () => {
    expect(
      resolveScanCompletion(
        { ...snapshot, lastScannedAtMs: null },
        { updatedAt: '2026-09-02T00:01:00Z', lastScannedAt: '2026-09-02T00:01:00Z', lastError: null },
        startedAt + 60_000,
      ),
    ).toEqual({ state: 'success' })
  })

  it('一覧から消えていれば（切断された等）打ち切る', () => {
    const result = resolveScanCompletion(snapshot, undefined, startedAt + 3000)
    expect(result.state).toBe('gone')
  })

  it('タイムアウトを過ぎたら現在値に関わらず打ち切る', () => {
    const result = resolveScanCompletion(
      snapshot,
      { updatedAt: '2026-09-01T00:00:00Z', lastScannedAt: '2026-08-31T00:00:00Z', lastError: null },
      startedAt + SCAN_COMPLETION_TIMEOUT_MS + 1,
    )
    expect(result.state).toBe('timeout')
  })
})
