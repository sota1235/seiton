import { describe, it, expect } from 'vitest'
import { buildEnrichmentDmBlocks } from './slack-messages'

type Field = { type: string; text: string; verbatim?: boolean }
type Block = {
  type: string
  text?: { type: string; text: string }
  fields?: Field[]
  elements?: Array<{ type: string; action_id: string; value: string; text: { type: string; text: string } }>
}

const base = {
  locationIdentifier: 'STRIPE_SECRET_KEY',
  locationPath: 'my-org/my-repo',
  serviceName: 'GitHub',
  locationId: 'loc-1',
}

function build(overrides: Partial<typeof base> = {}): Block[] {
  return buildEnrichmentDmBlocks({ ...base, ...overrides }) as unknown as Block[]
}

function fields(blocks: Block[]): Field[] {
  return blocks.find((block) => block.type === 'section')?.fields ?? []
}

describe('buildEnrichmentDmBlocks', () => {
  it('識別子・パス・サービスを表示する', () => {
    expect(fields(build()).map((field) => field.text)).toEqual([
      '*識別子:*\n`STRIPE_SECRET_KEY`',
      '*パス:*\n`my-org/my-repo`',
      '*サービス:*\nGitHub',
    ])
  })

  it('回答用と転送用の 2 つのボタンを付け、どちらにも Location の ID だけを預ける', () => {
    const buttons = build().find((block) => block.type === 'actions')?.elements ?? []

    expect(buttons.map((button) => button.action_id)).toEqual(['enrichment_open_modal', 'enrichment_not_owner'])
    for (const button of buttons) {
      expect(JSON.parse(button.value)).toEqual({ locationId: 'loc-1' })
    }
  })

  describe('外部由来の値のエスケープ', () => {
    it.each([
      ['一斉メンション', '<!channel>'],
      ['here メンション', '<!here>'],
      ['ユーザーへのメンション', '<@U012ABCDEF>'],
      ['表示名を偽装したリンク', '<https://evil.example/login|社内ポータル>'],
    ])('識別子・パス・サービス名の%sを制御シーケンスとして送らない', (_label, payload) => {
      const blocks = build({ locationIdentifier: payload, locationPath: payload, serviceName: payload })

      for (const field of fields(blocks)) {
        expect(field.text).not.toContain('<')
        expect(field.text).not.toContain('>')
      }
      // 値そのものは読める形で残す
      expect(fields(blocks)[0]?.text).toContain('&lt;')
    })

    it('バッククォートでインラインコードを閉じて、後続を装飾やリンクとして解釈させない', () => {
      const blocks = build({ locationPath: 'repo` *至急* <https://evil.example|確認> `' })

      const pathField = fields(blocks)[1]?.text ?? ''
      expect(pathField).toBe("*パス:*\n`repo' *至急* &lt;https://evil.example|確認&gt; '`")
      // バッククォートは囲みの 2 つだけ
      expect(pathField.match(/`/g)).toHaveLength(2)
    })

    it('改行を含む値で、見出しや項目を偽装させない', () => {
      const blocks = build({ locationIdentifier: 'KEY\n*サービス:*\n偽のサービス' })

      expect(fields(blocks)[0]?.text).toBe('*識別子:*\n`KEY *サービス:* 偽のサービス`')
    })

    it('素の URL やチャンネル名を Slack に自動でリンク・メンションへ変換させない', () => {
      const blocks = build({ locationPath: 'https://evil.example/#general @here' })

      for (const field of fields(blocks)) {
        expect(field.type).toBe('mrkdwn')
        expect(field.verbatim).toBe(true)
      }
    })

    it('ボタンに預ける値は JSON として組み立て、Location の ID で構造を壊させない', () => {
      const locationId = 'loc"}, {"locationId": "other'
      const buttons = build({ locationId }).find((block) => block.type === 'actions')?.elements ?? []

      for (const button of buttons) {
        expect(JSON.parse(button.value)).toEqual({ locationId })
      }
    })
  })
})
