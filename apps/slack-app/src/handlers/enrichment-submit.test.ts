import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  submitEnrichment: vi.fn().mockResolvedValue({
    credential: { id: 'sub-1', serviceName: 'My Service' },
    linkedLocationCount: 1,
    resolvedInboxCount: 1,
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
            service_name: { service_name_input: { value: 'My Service' } },
            key_type: { key_type_select: { selected_option: { value: 'api_key' } } },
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
          serviceName: 'My Service',
          keyType: 'api_key',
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
})
