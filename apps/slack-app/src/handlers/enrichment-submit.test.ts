import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  submitEnrichment: vi.fn().mockResolvedValue({
    credential: { id: 'sub-1', serviceName: 'My Service' },
    linkedLocationCount: 1,
  }),
  postMessage: vi.fn().mockResolvedValue({ ok: true }),
}))

import { registerEnrichmentSubmit } from './enrichment-submit'
import type { WebApiClient } from '../client/web-api'

describe('enrichment_submit handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()

    const mockApp = {
      view: vi.fn((_callbackId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }

    const mockWebApiClient = {
      submitEnrichment: mocks.submitEnrichment,
    } as unknown as WebApiClient

    registerEnrichmentSubmit(mockApp as never, mockWebApiClient)
  })

  it('フォーム値を抽出して enrichment API を呼び出す', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
            purpose: { purpose_input: { value: 'CI/CD' } },
            permissions: { permissions_input: { value: null } },
            owner_team: { owner_team_input: { value: 'Platform' } },
            sensitivity: { sensitivity_select: { selected_option: { value: 'high' } } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.submitEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        slackUserId: 'U12345',
        credential: expect.objectContaining({
          serviceId: 'svc-1',
          keyTypeId: 'kt-1',
        }),
      }),
    )
    // 操作対象の組織は渡さない（web が自身の設定で決める）
    expect(mocks.submitEnrichment.mock.calls[0]).toHaveLength(1)
    expect(mocks.submitEnrichment.mock.calls[0]?.[0]).not.toHaveProperty('organizationId')
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
      }),
    )
  })

  it('権限欄の入力を { source: manual, freeText } に変換して送る', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
            permissions: { permissions_input: { value: 'repo, write:packages' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.submitEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        credential: expect.objectContaining({
          permissions: { source: 'manual', freeText: 'repo, write:packages' },
        }),
      }),
    )
  })

  it('権限欄が空の場合は permissions を送らない', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
            permissions: { permissions_input: { value: '   ' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    const arg = mocks.submitEnrichment.mock.calls[0]?.[0]
    expect(arg.credential).not.toHaveProperty('permissions')
  })

  it('モーダルに預けた値に組織が書かれていても、API には渡さない', async () => {
    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      view: {
        // 以前のバージョンが開いたモーダルには organizationId と inboxItemId が入っている
        private_metadata: JSON.stringify({
          locationId: 'loc-1',
          inboxItemId: 'inbox-1',
          organizationId: 'org-other',
        }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.submitEnrichment).toHaveBeenCalledTimes(1)
    expect(mocks.submitEnrichment.mock.calls[0]).toHaveLength(1)
    expect(JSON.stringify(mocks.submitEnrichment.mock.calls[0])).not.toContain('org-other')
  })

  it('回答した人は Slack のペイロードの user から取り、フォームの値からは取らない', async () => {
    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1', slackUserId: 'UATTACKER1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
            slack_user: { slack_user_input: { value: 'UATTACKER1' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.submitEnrichment.mock.calls[0]?.[0].slackUserId).toBe('U12345')
  })

  it('完了メッセージのサービス名は mrkdwn として解釈されないようエスケープする', async () => {
    mocks.submitEnrichment.mockResolvedValueOnce({
      credential: { id: 'sub-1', serviceName: '<!channel> `*重要*` <https://evil.example|確認>' },
      linkedLocationCount: 1,
    })

    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    const text = mocks.postMessage.mock.calls[0]?.[0].text as string
    expect(text).toBe(
      "✅ `&lt;!channel&gt; '*重要*' &lt;https://evil.example|確認&gt;` の情報が登録されました。ご協力ありがとうございます！",
    )
    expect(text).not.toMatch(/[<>]/)
  })

  it('通常のサービス名はそのまま表示する', async () => {
    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.postMessage.mock.calls[0]?.[0].text).toBe(
      '✅ `My Service` の情報が登録されました。ご協力ありがとうございます！',
    )
  })

  it('API が失敗した場合、ユーザーにエラーを DM で通知する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    mocks.submitEnrichment.mockRejectedValueOnce(new Error('API request failed: 400'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('処理に失敗しました'),
      }),
    )
    consoleError.mockRestore()
  })

  it('private_metadata が不正な場合は API を呼ばずに終了する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      view: {
        private_metadata: 'not json',
        state: { values: {} },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.submitEnrichment).not.toHaveBeenCalled()
    expect(mocks.postMessage).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
