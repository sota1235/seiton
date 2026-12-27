import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TaskRow, type TaskItem } from './task-row'

const NOW = new Date('2026-06-15T12:00:00Z')

const rotationDue: TaskItem = {
  taskType: 'rotation_due',
  credentialId: 'cred-1',
  credentialName: '本番デプロイ用',
  serviceName: 'GitHub',
  keyTypeName: 'PAT',
  lastRotatedAt: '2026-03-01T12:00:00Z',
  rotationPeriodDays: 90,
  createdAt: '2025-01-01T00:00:00Z',
}

const expired: TaskItem = {
  taskType: 'expired',
  credentialId: 'cred-2',
  credentialName: null,
  serviceName: 'Google Cloud',
  keyTypeName: 'API Key',
  identifierHint: 'abcd',
  issuerExpiresAt: '2026-06-15T09:00:00Z',
}

const render = (task: TaskItem, showType = true) =>
  renderToStaticMarkup(<TaskRow task={task} showType={showType} />)

describe('TaskRow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('ローテーションは、最後のローテーションから間隔を足した期日と超過日数を出す', () => {
    // 3/1 + 90 日 = 5/30。6/15 は 16 日後
    expect(render(rotationDue)).toContain('2026/05/30（16 日超過）')
  })

  it('一度もローテーションしていなければ、登録日から数える', () => {
    expect(render({ ...rotationDue, lastRotatedAt: null, createdAt: '2026-03-02T12:00:00Z' })).toContain(
      '2026/05/31（15 日超過）',
    )
  })

  it('期限を過ぎて 1 日たっていないものは「0 日超過」にしない', () => {
    expect(render(expired)).toContain('（1 日未満の超過）')
  })

  it('名前がない Credential は、サービスと種別を見出しにして重ねて出さない', () => {
    const html = render(expired)
    expect(html.split('Google Cloud / API Key')).toHaveLength(2)
    expect(html).toContain('••••abcd')
  })

  it('種別のバッジは showType のときだけ出す', () => {
    expect(render(expired, true)).toContain('有効期限切れ')
    expect(render(expired, false)).not.toContain('有効期限切れ')
  })
})
