import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { findAdapter } from '../registry'
import { notionTokensAdapter } from './tokens'

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__/developers-tokens-v1.html')
const PAGE_URL = 'https://app.notion.com/developers/tokens?spaceId=11111111-2222-3333-4444-555555555555'

function loadFixture(): Document {
  ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(`${PAGE_URL}#main`)
  document.body.innerHTML = readFileSync(FIXTURE, 'utf-8')
  return document
}

describe('notionTokensAdapter', () => {
  it('spaceId 付きの URL で選ばれる', () => {
    expect(findAdapter(PAGE_URL)).toBe(notionTokensAdapter)
  })

  it('個人用アクセストークンを、権限と最終使用日を含めて抽出する', () => {
    const result = notionTokensAdapter.extract(loadFixture())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credentials[0]).toEqual({
      externalId: 'Example Workspace/テスト@2026-12-27',
      displayName: 'テスト',
      keyTypeName: 'Personal Access Token',
      identifierHint: null,
      configUrl: PAGE_URL,
      capabilities: ['Notion API', 'ワーカー'],
      metadata: { workspace: 'Example Workspace', status: '有効', created: '2026年12月27日' },
    })
    expect(result.credentials[1]).toMatchObject({ externalId: 'Example Workspace/CI@2026-12-27', lastUsedOn: '2026-12-20' })
    expect(result.warnings).toEqual([])
  })

  it('入れ替え中の同名のトークンは、片方がなくなっても ID が変わらない', () => {
    const doc = loadFixture()
    const [, oldRow, newRow] = Array.from(doc.querySelectorAll('tbody tr'))
    newRow!.querySelectorAll('td')[4]!.textContent = '2026年12月29日'
    oldRow!.remove()

    const result = notionTokensAdapter.extract(doc)
    expect(result.ok && result.credentials[1]!.externalId).toBe('Example Workspace/CI@2026-12-29')
  })

  it('名前と作成日が同じトークンも 1 件にまとめず、番号で区別する', () => {
    const result = notionTokensAdapter.extract(loadFixture())

    expect(result.ok && result.credentials.map((c) => c.externalId)).toEqual([
      'Example Workspace/テスト@2026-12-27',
      'Example Workspace/CI@2026-12-27',
      'Example Workspace/CI@2026-12-27#2',
    ])
  })

  it('テーブルがなければ PARSE_FAILED を返す', () => {
    document.body.innerHTML = '<main></main>'

    expect(notionTokensAdapter.extract(document)).toMatchObject({ ok: false, error: 'PARSE_FAILED' })
  })
})
