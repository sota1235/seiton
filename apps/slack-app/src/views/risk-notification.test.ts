import { describe, it, expect } from 'vitest'
import type { InboxItemDetail } from '../client/web-api'
import { buildRiskNotificationBlocks } from './risk-notification'

const baseItem: InboxItemDetail = {
  id: 'inbox-1',
  type: 'risk',
  status: 'open',
  severity: 'high',
  title: 'Test risk',
  description: 'Test description',
  location: {
    id: 'loc-1',
    identifier: 'ghp_****abcd',
    path: 'org/repo',
    integrationType: 'github',
    integrationName: 'GitHub App',
  },
  risk: {
    id: 'risk-1',
    severity: 'high',
    policyName: 'Overprivileged Key',
    policyDescription: 'Key has excessive permissions',
  },
  substance: {
    id: 'sub-1',
    ownerTeamName: 'Platform Team',
    ownerSlackUserId: 'U12345',
  },
}

describe('buildRiskNotificationBlocks', () => {
  it('ヘッダーブロックを含む', () => {
    const blocks = buildRiskNotificationBlocks(baseItem)

    const header = blocks.find((b) => b.type === 'header')
    expect(header).toBeDefined()
    expect((header as { text: { text: string } }).text.text).toContain(
      'リスクが検知されました',
    )
  })

  it('重要度と Location 情報を含む', () => {
    const blocks = buildRiskNotificationBlocks(baseItem)

    const sections = blocks.filter((b) => b.type === 'section')
    const locationSection = sections[0]
    expect(locationSection).toBeDefined()

    const text = (locationSection as { text: { text: string } }).text.text
    expect(text).toContain('high')
    expect(text).toContain('ghp_****abcd')
    expect(text).toContain('org/repo')
  })

  it('ポリシー情報を含む', () => {
    const blocks = buildRiskNotificationBlocks(baseItem)

    const sections = blocks.filter((b) => b.type === 'section')
    const policySection = sections.find((s) =>
      (s as { text: { text: string } }).text.text.includes('ポリシー'),
    )
    expect(policySection).toBeDefined()
    expect(
      (policySection as { text: { text: string } }).text.text,
    ).toContain('Overprivileged Key')
  })

  it('対応済み・スヌーズボタンを含む', () => {
    const blocks = buildRiskNotificationBlocks(baseItem)

    const actions = blocks.find((b) => b.type === 'actions')
    expect(actions).toBeDefined()

    const elements = (
      actions as { elements: Array<{ action_id: string; value: string }> }
    ).elements
    expect(elements).toHaveLength(2)
    expect(elements[0]!.action_id).toBe('risk_resolved')
    expect(elements[1]!.action_id).toBe('risk_snooze')

    const value = JSON.parse(elements[0]!.value)
    expect(value.riskId).toBe('risk-1')
    expect(value.inboxItemId).toBe('inbox-1')
  })

  it('Location がない場合でもエラーにならない', () => {
    const item = { ...baseItem, location: null }
    const blocks = buildRiskNotificationBlocks(item)

    expect(blocks.length).toBeGreaterThan(0)
  })
})
