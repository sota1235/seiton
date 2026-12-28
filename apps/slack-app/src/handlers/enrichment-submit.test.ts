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
        private_metadata: JSON.stringify({
          locationId: 'loc-1',
          inboxItemId: 'inbox-1',
          organizationId: 'org-1',
        }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
            purpose: { purpose_input: { value: 'CI/CD' } },
            permissions: { permissions_input: { value: null } },
            owner_team: { owner_team_select: { selected_option: { value: 'team-1' } } },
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
          ownerTeamId: 'team-1',
        }),
      }),
      'org-1',
    )
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
      }),
    )
  })

  it.each([
    ['チェックした Location', { selected_options: [{ value: 'loc-2' }, { value: 'loc-3' }] }, ['loc-2', 'loc-3']],
    ['何もチェックしなければ空', { selected_options: [] }, []],
    ['候補の欄がなければ空', undefined, []],
  ])('一緒に紐付ける Location を送る（%s）', async (_label, state, expected) => {
    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1', organizationId: 'org-1' }),
        state: {
          values: {
            service: { service_select: { selected_option: { value: 'svc-1' } } },
            key_type: { key_type_select: { selected_option: { value: 'kt-1' } } },
            ...(state && { additional_locations: { additional_locations_select: state } }),
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.submitEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'loc-1', additionalLocationIds: expected }),
      'org-1',
    )
  })

  it('権限欄の入力を { source: manual, freeText } に変換して送る', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({
          locationId: 'loc-1',
          inboxItemId: 'inbox-1',
          organizationId: 'org-1',
        }),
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
      'org-1',
    )
  })

  it('用途や権限にキーの値が入っていれば、該当の欄にエラーを出して送らない', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    // 本物の値と間違われないよう、実行時に組み立てる
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1', organizationId: 'org-1' }),
        state: {
          values: {
            purpose: { purpose_input: { value: `値は ${secret}` } },
            permissions: { permissions_input: { value: 'repo' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(ack).toHaveBeenCalledTimes(1)
    expect(ack).toHaveBeenCalledWith({
      response_action: 'errors',
      errors: { purpose: expect.stringContaining('値を消してから') },
    })
    expect(mocks.submitEnrichment).not.toHaveBeenCalled()
  })

  it('権限欄が空の場合は permissions を送らない', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({
          locationId: 'loc-1',
          inboxItemId: 'inbox-1',
          organizationId: 'org-1',
        }),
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

  it('API が失敗した場合、ユーザーにエラーを DM で通知する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    mocks.submitEnrichment.mockRejectedValueOnce(new Error('API request failed: 400'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({
          locationId: 'loc-1',
          inboxItemId: 'inbox-1',
          organizationId: 'org-1',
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
