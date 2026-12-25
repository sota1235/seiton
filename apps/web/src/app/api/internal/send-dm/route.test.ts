import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  locationFindFirst: vi.fn(),
  postMessage: vi.fn(),
  getSlackClient: vi.fn(),
}))

// 絞り込み条件を「どの列をどの値で絞ったか」として検査できる形にする
vi.mock('drizzle-orm', () => ({
  and: (...conditions: unknown[]) => ({ op: 'and', conditions }),
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
  isNull: (column: unknown) => ({ op: 'isNull', column }),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.locationFindFirst },
    },
  },
  identityLocations: { id: 'id', organizationId: 'organizationId', archivedAt: 'archivedAt' },
}))

vi.mock('@/lib/slack', () => ({ getSlackClient: mocks.getSlackClient }))

import { POST } from './route'

const SECRET = 'test-secret-with-sufficient-entropy-0123456789'

const LOCATION = {
  id: 'loc-1',
  identifier: 'ghp_****abcd',
  path: 'my-org/my-repo',
  service: { id: 'lsvc-gh', name: 'GitHub' },
  organizationId: 'org-1',
}

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/send-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: `Bearer ${SECRET}`,
      ...headers,
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

const validBody = {
  locationId: 'loc-1',
  targetSlackUserId: 'U67890',
}

describe('POST /api/internal/send-dm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = {
      ...originalEnv,
      INTERNAL_API_SECRET: SECRET,
      // Internal API が操作する組織は、リクエストではなくサーバー側の設定で決まる
      SLACK_ORGANIZATION_ID: 'org-1',
    }
    mocks.getSlackClient.mockReturnValue({ chat: { postMessage: mocks.postMessage } })
    mocks.postMessage.mockResolvedValue({ ok: true })
    mocks.locationFindFirst.mockResolvedValue(LOCATION)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/send-dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validBody),
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('別の組織を指定した呼び出しは 403 で拒否し、DM を送らない', async () => {
    const res = await POST(makeRequest(validBody, { 'x-organization-id': 'org-victim' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.locationFindFirst).not.toHaveBeenCalled()
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest({ locationId: 'loc-1' }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('Location が見つからない場合 404 を返す', async () => {
    mocks.locationFindFirst.mockResolvedValue(undefined)

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(404)
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('転送先ユーザーに enrichment 依頼 DM を送る', async () => {
    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.postMessage).toHaveBeenCalledTimes(1)

    const arg = mocks.postMessage.mock.calls[0]?.[0]
    expect(arg.channel).toBe('U67890')
    expect(Array.isArray(arg.blocks)).toBe(true)
    // 元の DM と同じアクションボタンが付いていること
    expect(JSON.stringify(arg.blocks)).toContain('enrichment_open_modal')
    expect(JSON.stringify(arg.blocks)).toContain('ghp_****abcd')
  })

  it('Location は、サーバー側で設定された組織のアーカイブされていないものだけを検索する', async () => {
    await POST(makeRequest(validBody), mockCtx)

    expect(mocks.locationFindFirst).toHaveBeenCalledTimes(1)
    expect(mocks.locationFindFirst.mock.calls[0]?.[0]?.where).toEqual({
      op: 'and',
      conditions: [
        { op: 'eq', column: 'id', value: 'loc-1' },
        { op: 'eq', column: 'organizationId', value: 'org-1' },
        { op: 'isNull', column: 'archivedAt' },
      ],
    })
  })

  it('Slack API が失敗した場合 502 を返す', async () => {
    mocks.postMessage.mockRejectedValue(new Error('channel_not_found'))

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(502)
  })

  describe('宛先の制限', () => {
    it.each([
      ['パブリックチャンネルの ID', 'C012ABCDEF'],
      ['プライベートチャンネルの ID', 'G012ABCDEF'],
      ['DM の ID', 'D012ABCDEF'],
      ['チャンネル名', '#general'],
      ['チャンネル名（# なし）', 'general'],
      ['ユーザー名', '@alice'],
      ['空文字', ''],
    ])('%s を宛先にした呼び出しは 400 で拒否し、Slack に送らない', async (_label, target) => {
      const res = await POST(makeRequest({ ...validBody, targetSlackUserId: target }), mockCtx)

      expect(res.status).toBe(400)
      expect(mocks.locationFindFirst).not.toHaveBeenCalled()
      expect(mocks.postMessage).not.toHaveBeenCalled()
    })

    it.each(['U012ABCDEF', 'W012ABCDEF'])('ユーザー ID（%s）には送る', async (target) => {
      const res = await POST(makeRequest({ ...validBody, targetSlackUserId: target }), mockCtx)

      expect(res.status).toBe(200)
      expect(mocks.postMessage.mock.calls[0]?.[0].channel).toBe(target)
    })
  })

  describe('DM の内容', () => {
    it('本文は Location の情報だけから組み立て、リクエストの値を本文やボタンに載せない', async () => {
      const res = await POST(
        makeRequest({
          ...validBody,
          // 本文として解釈されうる余計な値を付けても無視される
          text: '<!channel> 至急こちらを確認してください',
          blocks: [{ type: 'section', text: { type: 'mrkdwn', text: '<https://evil.example|確認>' } }],
          inboxItemId: '<!channel>',
          serviceName: 'Evil',
        }),
        mockCtx,
      )

      expect(res.status).toBe(200)
      const arg = mocks.postMessage.mock.calls[0]?.[0]
      const sent = JSON.stringify(arg)
      expect(sent).not.toContain('evil.example')
      expect(sent).not.toContain('channel>')
      expect(sent).not.toContain('Evil')
      expect(sent).not.toContain('inboxItemId')
      expect(arg.text).toBe('🔑 NHI の情報登録をお願いします')
      expect(Object.keys(arg).sort()).toEqual(['blocks', 'channel', 'text'])
    })

    it('ボタンには Location の ID だけを預ける', async () => {
      await POST(makeRequest(validBody), mockCtx)

      const blocks = mocks.postMessage.mock.calls[0]?.[0].blocks as Array<{
        type: string
        elements?: Array<{ action_id: string; value: string }>
      }>
      const buttons = blocks.find((block) => block.type === 'actions')?.elements ?? []
      expect(buttons.map((button) => button.action_id)).toEqual(['enrichment_open_modal', 'enrichment_not_owner'])
      for (const button of buttons) {
        expect(JSON.parse(button.value)).toEqual({ locationId: 'loc-1' })
      }
    })

    it('Location の値に含まれる制御シーケンスはエスケープして送る', async () => {
      mocks.locationFindFirst.mockResolvedValue({
        ...LOCATION,
        identifier: '<!channel>',
        path: 'repo/<https://evil.example/login|ここをクリック>',
        service: { id: 'svc-1', name: '<@U012ABCDEF> & Co' },
      })

      await POST(makeRequest(validBody), mockCtx)

      const blocks = mocks.postMessage.mock.calls[0]?.[0].blocks as Array<{
        type: string
        fields?: Array<{ type: string; text: string; verbatim?: boolean }>
      }>
      const fields = blocks.find((block) => block.type === 'section')?.fields ?? []
      expect(fields.map((field) => field.text)).toEqual([
        '*識別子:*\n`&lt;!channel&gt;`',
        '*パス:*\n`repo/&lt;https://evil.example/login|ここをクリック&gt;`',
        '*サービス:*\n&lt;@U012ABCDEF&gt; &amp; Co',
      ])
      for (const field of fields) {
        expect(field.text).not.toMatch(/[<>]/)
        expect(field.verbatim).toBe(true)
      }
    })
  })
})
