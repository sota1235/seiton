import { describe, it, expect } from 'vitest'
import { buildEnrichmentModal } from './enrichment-modal'
import type { LocationDetail } from '../client/web-api'

type TextObject = { type: string; text: string; verbatim?: boolean }
type Block = {
  type: string
  block_id?: string
  text?: TextObject
  element?: { options?: Array<{ text: TextObject; value: string }> }
}

function locationDetail(overrides: Partial<LocationDetail['location']> = {}): LocationDetail {
  return {
    location: {
      id: 'loc-1',
      identifier: 'STRIPE_SECRET_KEY',
      serviceName: 'GitHub',
      typeName: 'Repository Secret',
      path: 'my-org/my-repo',
      setterEmail: null,
      integrationName: null,
      ...overrides,
    },
    credential: null,
    unlinkedLocations: [],
  }
}

function blocksOf(detail: LocationDetail): Block[] {
  return buildEnrichmentModal(detail, '{"locationId":"loc-1"}', [], []).blocks as unknown as Block[]
}

describe('buildEnrichmentModal', () => {
  it('対象の Location を見出しに表示する', () => {
    const summary = blocksOf(locationDetail())[0]

    expect(summary?.text?.text).toBe('*対象:* `STRIPE_SECRET_KEY`\n*パス:* `my-org/my-repo`\n*サービス:* GitHub')
  })

  it('private_metadata をそのままモーダルに預ける', () => {
    const view = buildEnrichmentModal(locationDetail(), '{"locationId":"loc-1"}', [], [])

    expect(view.private_metadata).toBe('{"locationId":"loc-1"}')
    expect(view.callback_id).toBe('enrichment_submit')
  })

  describe('外部由来の値のエスケープ', () => {
    it('識別子・パス・サービス名の制御シーケンスを mrkdwn として解釈させない', () => {
      const summary = blocksOf(
        locationDetail({
          identifier: '<!channel>',
          path: 'repo/<https://evil.example/login|ここをクリック>',
          serviceName: '<@U012ABCDEF> & Co',
        }),
      )[0]

      expect(summary?.text?.text).toBe(
        '*対象:* `&lt;!channel&gt;`\n*パス:* `repo/&lt;https://evil.example/login|ここをクリック&gt;`\n*サービス:* &lt;@U012ABCDEF&gt; &amp; Co',
      )
      expect(summary?.text?.text).not.toMatch(/[<>]/)
    })

    it('バッククォートや改行で、項目の区切りを偽装させない', () => {
      const summary = blocksOf(locationDetail({ identifier: 'KEY`\n*サービス:* 偽のサービス' }))[0]

      expect(summary?.text?.text.split('\n')).toEqual([
        "*対象:* `KEY' *サービス:* 偽のサービス`",
        '*パス:* `my-org/my-repo`',
        '*サービス:* GitHub',
      ])
    })

    it('素の URL やチャンネル名を Slack に自動でリンクへ変換させない', () => {
      const summary = blocksOf(locationDetail({ path: 'https://evil.example/#general' }))[0]

      expect(summary?.text?.type).toBe('mrkdwn')
      expect(summary?.text?.verbatim).toBe(true)
    })

    it('同じ識別子の Location の選択肢もエスケープする', () => {
      const detail = locationDetail()
      detail.unlinkedLocations = [
        {
          id: 'loc-2',
          identifier: 'STRIPE_SECRET_KEY',
          serviceName: '<!here>',
          path: 'repo`<https://evil.example|x>',
          integrationName: null,
        },
      ]

      const checkboxes = blocksOf(detail).find((block) => block.block_id === 'additional_locations')
      const option = checkboxes?.element?.options?.[0]

      expect(option?.value).toBe('loc-2')
      expect(option?.text).toEqual({
        type: 'mrkdwn',
        text: "`repo'&lt;https://evil.example|x&gt;` (&lt;!here&gt;)",
        verbatim: true,
      })
    })
  })

  it('サービス名・チーム名の選択肢は plain_text で表示する（装飾や制御シーケンスとして解釈されない）', () => {
    const view = buildEnrichmentModal(
      locationDetail(),
      '{}',
      [{ id: 'team-1', name: '<!channel>' }],
      [{ id: 'svc-1', name: '<https://evil.example|x>', iconUrl: null, isPreset: false, isActive: true, keyTypes: [] }],
    )
    const blocks = view.blocks as unknown as Block[]

    const serviceOption = blocks.find((block) => block.block_id === 'service')?.element?.options?.[0]
    const teamOption = blocks.find((block) => block.block_id === 'owner_team')?.element?.options?.[0]
    expect(serviceOption?.text).toEqual({ type: 'plain_text', text: '<https://evil.example|x>' })
    expect(teamOption?.text).toEqual({ type: 'plain_text', text: '<!channel>' })
  })
})
