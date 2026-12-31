import { describe, it, expect } from 'vitest'
import type { CredentialCandidate } from '../adapters/types'
import type { MaskedHint } from './sanitize'
import { buildSyncPayload } from './payload'
import type { ScanSuccess } from './messages'

const SCAN: ScanSuccess = {
  adapter: { id: 'notion', version: 1, servicePresetName: 'Notion' },
  extraction: {
    ok: true,
    warnings: [],
    credentials: [
      {
        externalId: 'ext-1',
        displayName: 'CI Deploy Bot',
        keyTypeName: 'Internal Integration Secret',
        identifierHint: '3kfa' as MaskedHint,
        configUrl: 'https://www.notion.so/my-integrations/internal/ext-1',
        metadata: { workspaceName: 'Acme' },
      },
    ],
  },
}

function withCredential(fields: Partial<CredentialCandidate>): ScanSuccess {
  if (!SCAN.extraction.ok) throw new Error('unreachable')
  return {
    ...SCAN,
    extraction: { ...SCAN.extraction, credentials: [{ ...SCAN.extraction.credentials[0]!, ...fields }] },
  }
}

describe('buildSyncPayload', () => {
  it('metadata を落としてサーバー送信用ペイロードを組み立てる', () => {
    const payload = buildSyncPayload(SCAN, 'user-1')

    expect(payload).toEqual({
      source: 'notion',
      adapterVersion: 1,
      servicePresetName: 'Notion',
      candidates: [
        {
          externalId: 'ext-1',
          displayName: 'CI Deploy Bot',
          keyTypeName: 'Internal Integration Secret',
          identifierHint: '3kfa',
          configUrl: 'https://www.notion.so/my-integrations/internal/ext-1',
        },
      ],
    })
    expect(JSON.stringify(payload)).not.toContain('workspaceName')
  })

  it('抽出失敗の結果からは組み立てられない', () => {
    const failed: ScanSuccess = {
      ...SCAN,
      extraction: { ok: false, error: 'PARSE_FAILED', detail: 'layout changed' },
    }

    expect(() => buildSyncPayload(failed, 'user-1')).toThrow()
  })

  it('スキーマ違反のヒント（長すぎる等）は送信前に弾く', () => {
    const tampered: ScanSuccess = {
      ...SCAN,
      extraction: {
        ok: true,
        warnings: [],
        credentials: [
          {
            ...SCAN.extraction.ok ? SCAN.extraction.credentials[0]! : (undefined as never),
            identifierHint: 'secret_abcdefghijklmnop' as MaskedHint,
          },
        ],
      },
    }

    expect(() => buildSyncPayload(tampered, 'user-1')).toThrow()
  })

  it('権限と最終使用日があれば送る', () => {
    const scan = withCredential({ capabilities: ['Notion API'], lastUsedOn: '2026-12-20' })

    expect(buildSyncPayload(scan, 'user-1').candidates[0]).toMatchObject({
      capabilities: ['Notion API'],
      lastUsedOn: '2026-12-20',
    })
  })

  it('権限にシークレットらしい文字列が混ざっていれば送信前に弾く', () => {
    const scan = withCredential({ capabilities: ['ntn_abcdefghijklmnopqrstuvwxyz'] })

    expect(() => buildSyncPayload(scan, 'user-1')).toThrow()
  })

  it('本人の分しか表示されないページは、source を seiton のユーザーごとに分ける', () => {
    const scan: ScanSuccess = { ...SCAN, adapter: { id: 'notion-pat', version: 1, servicePresetName: 'Notion' } }

    expect(buildSyncPayload(scan, 'user-1').source).toBe('notion-pat:user-1')
    // users.id は最大 36 文字。DB の source（50 文字）に収まること
    expect(buildSyncPayload(scan, 'x'.repeat(36)).source).toHaveLength(47)
  })

  it('読み取れなかった行があれば partial を付ける（消失を判定させない）', () => {
    if (!SCAN.extraction.ok) throw new Error('unreachable')
    const scan: ScanSuccess = { ...SCAN, extraction: { ...SCAN.extraction, warnings: ['Skipped a row'] } }

    expect(buildSyncPayload(scan, 'user-1').partial).toBe(true)
    expect(buildSyncPayload(SCAN, 'user-1')).not.toHaveProperty('partial')
  })

  it('抽出結果が source を指定していれば、アダプタの id より優先する', () => {
    if (!SCAN.extraction.ok) throw new Error('unreachable')
    const scan: ScanSuccess = { ...SCAN, extraction: { ...SCAN.extraction, source: 'notion-links' } }

    expect(buildSyncPayload(scan, 'user-1').source).toBe('notion-links')
  })

  it('権限の説明が長い文でも送れる', () => {
    const text = 'Read content, update content, insert content, read comments, insert comments, read user information including email addresses'

    expect(buildSyncPayload(withCredential({ capabilities: [text] }), 'user-1').candidates[0]!.capabilities).toEqual([text])
  })

  it('https 以外の設定ページの URL を、値を含まないメッセージで弾く', () => {
    const scan = withCredential({ configUrl: 'javascript:alert(1)' })

    expect(() => buildSyncPayload(scan, 'user-1')).toThrow(/（candidates\.0\.configUrl）$/)
  })

  it('詳細ページのスキャンでは消失を判定しない（読み取れない行がなくても partial にする）', () => {
    const detail = { ...SCAN, adapter: { ...SCAN.adapter, id: 'notion-connection' } }

    expect(buildSyncPayload(detail, 'user-1')).toMatchObject({ partial: true, detailPage: true })
    expect(buildSyncPayload(SCAN, 'user-1')).not.toHaveProperty('partial')
    expect(buildSyncPayload(SCAN, 'user-1')).not.toHaveProperty('detailPage')
  })
})
