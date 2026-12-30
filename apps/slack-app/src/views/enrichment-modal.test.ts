import { describe, expect, it } from 'vitest'
import type { LocationDetail } from '../client/web-api'
import { buildEnrichmentModal } from './enrichment-modal'

/** 上限を超えると、Slack はモーダルを開かずにエラーを返す（Block Kit の仕様） */
const MAX_CHECKBOXES = 10
const MAX_SELECT_OPTIONS = 100
const MAX_OPTION_TEXT = 75

function buildAdditional(paths: string[], serviceName = 'GitHub', name: string | null = null) {
  const detail: LocationDetail = {
    location: {
      id: 'loc-1', name, identifier: 'STRIPE_KEY', serviceName: 'GitHub', typeName: 'Actions Secret',
      path: 'org/repo', setterEmail: null, integrationName: null,
    },
    credential: null,
    unlinkedLocations: paths.map((path, i) => ({
      id: `other-${i}`, identifier: 'STRIPE_KEY', serviceName, path, integrationName: null,
    })),
  }
  const { blocks } = buildEnrichmentModal(detail, '{}', [], [])
  const block = blocks.find((b) => 'block_id' in b && b.block_id === 'additional_locations') as unknown as
    | { element: { type: string; action_id: string; options: { text: { text: string }; value: string }[] } }
    | undefined
  return { element: block?.element, texts: JSON.stringify(blocks) }
}

const paths = (count: number) => Array.from({ length: count }, (_, i) => `org/repo-${i}`)

describe('buildEnrichmentModal の、一緒に紐付ける Location', () => {
  it('候補がなければ欄を出さない', () => {
    expect(buildAdditional([]).element).toBeUndefined()
  })

  it('チェックボックスの上限までは、チェックボックスで出す', () => {
    const { element } = buildAdditional(paths(MAX_CHECKBOXES))
    expect(element?.type).toBe('checkboxes')
    expect(element?.options).toHaveLength(MAX_CHECKBOXES)
  })

  it('上限を超えたら、すべての候補を複数選択のメニューで出す', () => {
    const { element } = buildAdditional(paths(MAX_CHECKBOXES + 1))
    expect(element?.type).toBe('multi_static_select')
    // 送信時は、どちらの形でも同じ場所から選択を読む
    expect(element?.action_id).toBe('additional_locations_select')
    expect(element?.options.map((o) => o.value)).toEqual(paths(MAX_CHECKBOXES + 1).map((_, i) => `other-${i}`))
  })

  it('メニューの上限も超えたら、出せない件数を伝える', () => {
    const { element, texts } = buildAdditional(paths(MAX_SELECT_OPTIONS + 3))
    expect(element?.options).toHaveLength(MAX_SELECT_OPTIONS)
    expect(texts).toContain('ほかに 3 件')
    expect(buildAdditional(paths(MAX_SELECT_OPTIONS)).texts).not.toContain('ほかに')
  })

  it('長いパスは、見分けやすい末尾とサービス名を残して縮める', () => {
    const { element } = buildAdditional([`projects/${'x'.repeat(100)}/secrets/STRIPE_KEY`, 'org/short'])
    const [long, short] = element!.options.map((o) => o.text.text)
    expect(long!.length).toBe(MAX_OPTION_TEXT)
    expect(long).toMatch(/^projects\/.*….*\/secrets\/STRIPE_KEY \(GitHub\)$/)
    expect(short).toBe('org/short (GitHub)')

    const both = buildAdditional(['x'.repeat(100)], 'サービス'.repeat(25)).element!.options[0]!.text.text
    expect(both.length).toBe(MAX_OPTION_TEXT)
  })
})

describe('buildEnrichmentModal の対象の表示', () => {
  it('名前があれば識別子と並べ、名前に含まれる記号をメンションとして解釈させない', () => {
    expect(buildAdditional([], 'GitHub', '決済 <!channel>').texts).toContain('*対象:* `決済 &lt;!channel&gt;`（`STRIPE_KEY`）')
    expect(buildAdditional([]).texts).toContain('*対象:* `STRIPE_KEY`\\n')
  })
})
