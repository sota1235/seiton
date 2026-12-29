import { describe, expect, it } from 'vitest'
import { buildInputRequestBlocks, inputRequestFallbackText } from './slack-messages'

const message = {
  locationId: 'loc-1',
  identifier: 'STRIPE_KEY',
  path: 'org/repo',
  serviceName: 'GitHub',
  typeName: 'Repository',
  requesterName: '佐藤',
}

describe('buildInputRequestBlocks', () => {
  it('3 つのボタンに、対象の Location を載せる', () => {
    const actions = buildInputRequestBlocks(message, 'https://seiton.example.com').find(({ type }) => type === 'actions')
    expect(actions).toMatchObject({
      elements: ['enrichment_open_modal', 'enrichment_not_owner', 'input_request_decline'].map((action_id) => ({
        action_id,
        value: '{"locationId":"loc-1"}',
      })),
    })
  })

  it('名前やパスに含まれる記号を、メンションや書式として解釈させない', () => {
    const hostile = { ...message, identifier: '`<!channel>', path: '<https://evil.example|x>', requesterName: '<@U1>' }
    const text = JSON.stringify(buildInputRequestBlocks(hostile, 'https://seiton.example.com'))
    expect(text).not.toMatch(/<!channel>|<https:\/\/evil|<@U1>/)
    expect(text).toContain("`'&lt;!channel&gt;`")
    expect(inputRequestFallbackText(hostile)).not.toContain('<')
  })

  it('長いパスでも Slack の上限に収まる', () => {
    const blocks = buildInputRequestBlocks({ ...message, path: '&'.repeat(5000) }, 'https://seiton.example.com')
    const section = blocks.find((block) => block.type === 'section' && 'fields' in block)
    const fields = (section as { fields: { text: string }[] }).fields
    expect(Math.max(...fields.map(({ text }) => text.length))).toBeLessThanOrEqual(2000)
  })
})
