import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFindFirst = vi.fn()
const mockDecrypt = vi.fn()

vi.mock('../db', () => ({
  getCredentialsDb: () => ({
    query: {
      integrationCredentials: {
        findFirst: mockFindFirst,
      },
    },
  }),
}))

vi.mock('../schema/index', () => ({
  integrationCredentials: {
    integrationId: 'integration_id',
    organizationId: 'organization_id',
  },
}))

vi.mock('../encryption', () => ({
  getEncryptionProvider: () => ({
    decrypt: mockDecrypt,
  }),
}))

describe('credential-reader', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('readCredential', () => {
    it('存在する credential を復号して返す', async () => {
      const payload = { type: 'gcp', serviceAccountKeyJson: '{}', organizationId: null, projectId: null }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readCredential } = await import('./credential-reader')
      const result = await readCredential('int-1', 'org-1')

      expect(result).toEqual(payload)
      expect(mockDecrypt).toHaveBeenCalledWith('encrypted')
    })

    it('存在しない credential で null を返す', async () => {
      mockFindFirst.mockResolvedValue(undefined)

      const { readCredential } = await import('./credential-reader')
      const result = await readCredential('int-1', 'org-1')

      expect(result).toBeNull()
      expect(mockDecrypt).not.toHaveBeenCalled()
    })
  })

  describe('readAnthropicCredential', () => {
    it('Anthropic タイプの credential を返し、他タイプでは null を返す', async () => {
      const payload = { type: 'anthropic', adminApiKey: 'sk-ant-admin01-secret' }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readAnthropicCredential } = await import('./credential-reader')
      expect(await readAnthropicCredential('int-1', 'org-1')).toEqual(payload)

      mockDecrypt.mockResolvedValue(JSON.stringify({ type: 'cloudflare', apiToken: 't', accountId: 'a' }))
      expect(await readAnthropicCredential('int-1', 'org-1')).toBeNull()
    })
  })

  describe('readOpenAICredential', () => {
    it('OpenAI タイプの credential を返し、他タイプでは null を返す', async () => {
      const payload = { type: 'openai', adminApiKey: 'sk-admin-secret' }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readOpenAICredential } = await import('./credential-reader')
      expect(await readOpenAICredential('int-1', 'org-1')).toEqual(payload)

      mockDecrypt.mockResolvedValue(JSON.stringify({ type: 'anthropic', adminApiKey: 'k' }))
      expect(await readOpenAICredential('int-1', 'org-1')).toBeNull()
    })
  })

  describe('readDevinCredential', () => {
    it('Devin タイプの credential を返し、他タイプでは null を返す', async () => {
      const payload = { type: 'devin', apiKey: 'cog_secret', organizationId: null }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readDevinCredential } = await import('./credential-reader')
      expect(await readDevinCredential('int-1', 'org-1')).toEqual(payload)

      mockDecrypt.mockResolvedValue(JSON.stringify({ type: 'cloudflare', apiToken: 't', accountId: 'a' }))
      expect(await readDevinCredential('int-1', 'org-1')).toBeNull()
    })
  })

  describe('readGCPCredential', () => {
    it('GCP タイプの credential を返す', async () => {
      const payload = { type: 'gcp', serviceAccountKeyJson: '{}', organizationId: '123', projectId: 'proj' }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readGCPCredential } = await import('./credential-reader')
      const result = await readGCPCredential('int-1', 'org-1')

      expect(result).toEqual(payload)
    })

    it('GitHub タイプの credential では null を返す', async () => {
      const payload = { type: 'github', appId: '1', privateKey: 'key', installationId: 1, method: 'private_key' }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readGCPCredential } = await import('./credential-reader')
      const result = await readGCPCredential('int-1', 'org-1')

      expect(result).toBeNull()
    })
  })

  describe('readGitHubCredential', () => {
    it('GitHub タイプの credential を返す', async () => {
      const payload = { type: 'github', appId: '1', privateKey: 'key', installationId: 1, method: 'private_key' }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readGitHubCredential } = await import('./credential-reader')
      const result = await readGitHubCredential('int-1', 'org-1')

      expect(result).toEqual(payload)
    })

    it('GCP タイプの credential では null を返す', async () => {
      const payload = { type: 'gcp', serviceAccountKeyJson: '{}', organizationId: null, projectId: null }
      mockFindFirst.mockResolvedValue({ encryptedPayload: 'encrypted' })
      mockDecrypt.mockResolvedValue(JSON.stringify(payload))

      const { readGitHubCredential } = await import('./credential-reader')
      const result = await readGitHubCredential('int-1', 'org-1')

      expect(result).toBeNull()
    })
  })

  describe('hasCredential', () => {
    it('credential が存在する場合 true を返す', async () => {
      mockFindFirst.mockResolvedValue({ id: 'some-id' })

      const { hasCredential } = await import('./credential-reader')
      const result = await hasCredential('int-1', 'org-1')

      expect(result).toBe(true)
    })

    it('credential が存在しない場合 false を返す', async () => {
      mockFindFirst.mockResolvedValue(undefined)

      const { hasCredential } = await import('./credential-reader')
      const result = await hasCredential('int-1', 'org-1')

      expect(result).toBe(false)
    })
  })
})
