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

  it('上限を超えた分は切り詰め、件数を伝える warn を 1 件だけ追加する', () => {
    const collector = createScanLogCollector(3)
    for (let i = 1; i <= 5; i++) {
      collector.warn(`message ${i}`)
    }

    const entries = collector.drain()
    // 上限 3 のうち 1 枠は超過通知用: 実エントリ 2 件 + 通知 1 件
    expect(entries).toHaveLength(3)
    expect(entries[0]?.message).toBe('message 1')
    expect(entries[1]?.message).toBe('message 2')
    expect(entries[2]).toEqual({
      sequence: 3,
      level: 'warn',
      message: 'ほか 3 件のログは記録されませんでした',
    })
    // 切り詰められても console には全件出力される
    expect(console.warn).toHaveBeenCalledTimes(5)
  })

  it('message は 2000 文字に切り詰める', () => {
    const collector = createScanLogCollector()
    collector.warn('a'.repeat(3000))

    expect(collector.drain()[0]?.message).toHaveLength(2000)
  })
})
