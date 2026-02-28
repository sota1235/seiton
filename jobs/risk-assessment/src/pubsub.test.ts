import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RiskFlaggedMessage } from '@seiton/shared'

const mockPublishMessage = vi.fn().mockResolvedValue('message-id')
const mockTopic = vi.fn().mockReturnValue({ publishMessage: mockPublishMessage })

vi.mock('@google-cloud/pubsub', () => {
  return {
    PubSub: function () {
      return { topic: mockTopic }
    },
  }
})

const { publishRiskFlagged } = await import('./pubsub')

describe('publishRiskFlagged', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const message: RiskFlaggedMessage = {
    organizationId: 'org-1',
    riskId: 'risk-1',
    inboxItemId: 'inbox-1',
    locationId: 'loc-1',
    substanceId: 'sub-1',
    policyName: 'Test Policy',
    policyDescription: 'Test description',
    severity: 'high',
  }

  it('risk-flagged トピックにメッセージを publish する', async () => {
    await publishRiskFlagged(message)

    expect(mockTopic).toHaveBeenCalledWith('risk-flagged')
    expect(mockPublishMessage).toHaveBeenCalledWith({ json: message })
  })

  it('publish 失敗時にエラーを throw する', async () => {
    mockPublishMessage.mockRejectedValueOnce(new Error('publish failed'))

    await expect(publishRiskFlagged(message)).rejects.toThrow('publish failed')
  })
})
