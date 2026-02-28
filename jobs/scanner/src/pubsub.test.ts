import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NhiDetectedMessage } from '@seiton/shared'

const mockPublishMessage = vi.fn().mockResolvedValue('message-id')
const mockTopic = vi.fn().mockReturnValue({ publishMessage: mockPublishMessage })

vi.mock('@google-cloud/pubsub', () => {
  return {
    PubSub: function () {
      return { topic: mockTopic }
    },
  }
})

const { publishNhiDetected } = await import('./pubsub')

describe('publishNhiDetected', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const message: NhiDetectedMessage = {
    organizationId: 'org-1',
    integrationId: 'int-1',
    locationIds: ['loc-1', 'loc-2'],
    action: 'scan_completed',
  }

  it('nhi-detected トピックにメッセージを publish する', async () => {
    await publishNhiDetected(message)

    expect(mockTopic).toHaveBeenCalledWith('nhi-detected')
    expect(mockPublishMessage).toHaveBeenCalledWith({ json: message })
  })

  it('publish 失敗時にエラーを throw する', async () => {
    mockPublishMessage.mockRejectedValueOnce(new Error('publish failed'))

    await expect(publishNhiDetected(message)).rejects.toThrow('publish failed')
  })
})
