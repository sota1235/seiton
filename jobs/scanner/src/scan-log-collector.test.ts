import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createScanLogCollector } from './scan-log-collector'

describe('createScanLogCollector', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('info / warn / error を発生順に sequence 採番して記録する', () => {
    const collector = createScanLogCollector()
    collector.info('start')
    collector.warn('something odd', { projectId: 'p1' })
    collector.error('boom')

    expect(collector.drain()).toEqual([
      { sequence: 1, level: 'info', message: 'start' },
      { sequence: 2, level: 'warn', message: 'something odd', context: { projectId: 'p1' } },
      { sequence: 3, level: 'error', message: 'boom' },
    ])
  })

  it('info のみの場合 hasWarnings は false', () => {
    const collector = createScanLogCollector()
    collector.info('start')

    expect(collector.hasWarnings()).toBe(false)
  })

  it('warn か error があると hasWarnings は true', () => {
    const warnCollector = createScanLogCollector()
    warnCollector.warn('w')
    expect(warnCollector.hasWarnings()).toBe(true)

    const errorCollector = createScanLogCollector()
    errorCollector.error('e')
    expect(errorCollector.hasWarnings()).toBe(true)
  })

  it('console にも従来どおり [scanner] プレフィックス付きで出力する', () => {
    const collector = createScanLogCollector()
    collector.info('info message')
    collector.warn('warn message')
    collector.error('error message')

    expect(console.log).toHaveBeenCalledWith('[scanner] info message')
    expect(console.warn).toHaveBeenCalledWith('[scanner] warn message')
    expect(console.error).toHaveBeenCalledWith('[scanner] error message')
  })

  it('ちょうど上限の件数は切り詰めずに全件返す', () => {
    const collector = createScanLogCollector(3)
    collector.info('message 1')
    collector.info('message 2')
    collector.info('message 3')

    const entries = collector.drain()
    expect(entries).toHaveLength(3)
    expect(entries.map((e) => e.message)).toEqual(['message 1', 'message 2', 'message 3'])
  })

  it('上限を超えた分は切り詰め、件数を伝える info 通知を 1 件だけ追加する', () => {
    const collector = createScanLogCollector(3)
    for (let i = 1; i <= 5; i++) {
      collector.warn(`message ${i}`)
    }

    const entries = collector.drain()
    // 通知エントリを収めるため末尾を 1 件削る: 実エントリ 2 件 + 通知 1 件
    expect(entries).toHaveLength(3)
    expect(entries[0]?.message).toBe('message 1')
    expect(entries[1]?.message).toBe('message 2')
    // 通知はスキャン自体の警告ではないため info（success スキャンに warn が混ざらない）
    expect(entries[2]).toEqual({
      sequence: 6,
      level: 'info',
      message: 'ほか 3 件のログは記録されませんでした',
    })
    // 切り詰められても console には全件出力される
    expect(console.warn).toHaveBeenCalledTimes(5)
  })

  it('上限到達後の error（失敗原因）は切り詰めずに退避して返す', () => {
    const collector = createScanLogCollector(3)
    collector.info('message 1')
    collector.info('message 2')
    collector.info('message 3')
    collector.error('スキャンが失敗しました: fatal')

    const entries = collector.drain()
    expect(entries).toHaveLength(3)
    expect(entries[0]?.message).toBe('message 1')
    expect(entries[1]).toEqual({
      sequence: 4,
      level: 'error',
      message: 'スキャンが失敗しました: fatal',
    })
    expect(entries[2]?.level).toBe('info')
    expect(entries[2]?.message).toBe('ほか 2 件のログは記録されませんでした')
  })

  it('超過通知だけでは hasWarnings は true にならない', () => {
    const collector = createScanLogCollector(2)
    collector.info('message 1')
    collector.info('message 2')
    collector.info('message 3')

    expect(collector.hasWarnings()).toBe(false)
    expect(collector.drain().every((e) => e.level === 'info')).toBe(true)
  })
})
