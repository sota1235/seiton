import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Message } from '@google-cloud/pubsub'
import type { RiskFlaggedMessage } from '@seiton/shared'
import type { InboxItemDetail, WebApiClient } from '../client/web-api'
import { createRiskFlaggedHandler } from './risk-flagged-handler'

function createMockMessage(data: RiskFlaggedMessage): Message {
  return {
    data: Buffer.from(JSON.stringify(data)),
    ack: vi.fn(),
    nack: vi.fn(),
  } as unknown as Message
}

const riskFlaggedData: RiskFlaggedMessage = {
  organizationId: 'org-1',
  riskId: 'risk-1',
  inboxItemId: 'inbox-1',
  locationId: 'loc-1',
  substanceId: 'sub-1',
  policyName: 'Overprivileged Key',
  policyDescription: 'Key has excessive permissions',
  severity: 'high',
}

const inboxItemWithOwner: InboxItemDetail = {
  id: 'inbox-1',
  type: 'risk',
  status: 'open',
  severity: 'high',
  title: 'Overprivileged Key: org/repo',
  description: null,
  location: {
    id: 'loc-1',
    identifier: 'ghp_****abcd',
    path: 'org/repo',
    integrationType: 'github',
    integrationName: 'GitHub App',
  },
  risk: {
    id: 'risk-1',
    severity: 'high',
    policyName: 'Overprivileged Key',
    policyDescription: 'Key has excessive permissions',
  },
  substance: {
    id: 'sub-1',
    ownerTeamName: 'Platform Team',
    ownerSlackUserId: 'U12345',
  },
}

const inboxItemWithoutOwner: InboxItemDetail = {
  ...inboxItemWithOwner,
  substance: {
    id: 'sub-1',
    ownerTeamName: 'Platform Team',
    ownerSlackUserId: null,
  },
}

describe('createRiskFlaggedHandler', () => {
  let mockWebApiClient: WebApiClient
  let mockSlackClient: { chat: { postMessage: ReturnType<typeof vi.fn> } }

  beforeEach(() => {
    vi.clearAllMocks()
    mockWebApiClient = {
      getInboxItem: vi.fn(),
    } as unknown as WebApiClient
    mockSlackClient = {
      chat: { postMessage: vi.fn().mockResolvedValue({ ok: true }) },
    }
  })

  it('ownerSlackUserId が設定されている場合、DM を送信する', async () => {
    vi.mocked(mockWebApiClient.getInboxItem).mockResolvedValue(inboxItemWithOwner)

    const handler = createRiskFlaggedHandler(
      mockWebApiClient,
      mockSlackClient as never,
      'org-1',
    )

    await handler(createMockMessage(riskFlaggedData))

    expect(mockWebApiClient.getInboxItem).toHaveBeenCalledWith('inbox-1', 'org-1')
    expect(mockSlackClient.chat.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('リスクが検知されました'),
        blocks: expect.any(Array),
      }),
    )
  })

  it('ownerSlackUserId が null の場合、DM を送信しない', async () => {
    vi.mocked(mockWebApiClient.getInboxItem).mockResolvedValue(inboxItemWithoutOwner)

    const handler = createRiskFlaggedHandler(
      mockWebApiClient,
      mockSlackClient as never,
      'org-1',
    )

    await handler(createMockMessage(riskFlaggedData))

    expect(mockWebApiClient.getInboxItem).toHaveBeenCalledWith('inbox-1', 'org-1')
    expect(mockSlackClient.chat.postMessage).not.toHaveBeenCalled()
  })

  it('substance が null の場合、DM を送信しない', async () => {
    vi.mocked(mockWebApiClient.getInboxItem).mockResolvedValue({
      ...inboxItemWithOwner,
      substance: null,
    })

    const handler = createRiskFlaggedHandler(
      mockWebApiClient,
      mockSlackClient as never,
      'org-1',
    )

    await handler(createMockMessage(riskFlaggedData))

    expect(mockSlackClient.chat.postMessage).not.toHaveBeenCalled()
  })
})
