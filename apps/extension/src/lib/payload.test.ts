import { describe, it, expect } from 'vitest'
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

describe('buildSyncPayload', () => {
  it('metadata を落としてサーバー送信用ペイロードを組み立てる', () => {
    const payload = buildSyncPayload(SCAN)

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

    expect(() => buildSyncPayload(failed)).toThrow()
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

    expect(() => buildSyncPayload(tampered)).toThrow()
  })
})
