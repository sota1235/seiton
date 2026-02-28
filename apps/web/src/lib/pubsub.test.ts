import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { EnrichmentCompletedMessage } from '@seiton/shared'

const mockPublishMessage = vi.fn().mockResolvedValue('message-id')
const mockTopic = vi.fn().mockReturnValue({ publishMessage: mockPublishMessage })

vi.mock('@google-cloud/pubsub', () => {
  return {
    PubSub: function () {
      return { topic: mockTopic }
    },
  }
})

const { publishEnrichmentCompleted } = await import('./pubsub')

describe('publishEnrichmentCompleted', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const message: EnrichmentCompletedMessage = {
    organizationId: 'org-1',
    substanceId: 'sub-1',
    locationIds: ['loc-1'],
  }

  it('enrichment-completed トピックにメッセージを publish する', async () => {
    await publishEnrichmentCompleted(message)

    expect(mockTopic).toHaveBeenCalledWith('enrichment-completed')
    expect(mockPublishMessage).toHaveBeenCalledWith({ json: message })
  })

  it('publish 失敗時にエラーを throw する', async () => {
    mockPublishMessage.mockRejectedValueOnce(new Error('publish failed'))

    await expect(publishEnrichmentCompleted(message)).rejects.toThrow('publish failed')
  })
})
