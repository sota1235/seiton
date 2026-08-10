import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockDelete = vi.fn()
const mockEncrypt = vi.fn()

vi.mock('../db', () => ({
  getCredentialsDb: () => ({
    insert: mockInsert,
    delete: mockDelete,
  }),
}))

vi.mock('../schema/index', () => ({
  integrationCredentials: {
    integrationId: 'integration_id',
  },
}))

vi.mock('../encryption', () => ({
  getEncryptionProvider: () => ({
    encrypt: mockEncrypt,
  }),
}))

vi.mock('@paralleldrive/cuid2', () => ({
  createId: () => 'test-cuid-id',
}))

describe('credential-store', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('storeCredential', () => {
    it('payload を暗号化して INSERT する', async () => {
      mockEncrypt.mockResolvedValue('encrypted-data')
      const mockOnConflictDoUpdate = vi.fn().mockResolvedValue(undefined)
      const mockValues = vi.fn().mockReturnValue({ onConflictDoUpdate: mockOnConflictDoUpdate })
      mockInsert.mockReturnValue({ values: mockValues })

      const { storeCredential } = await import('./credential-store')

      await storeCredential({
        integrationId: 'int-1',
        organizationId: 'org-1',
        integrationType: 'gcp',
        payload: {
          type: 'gcp',
          serviceAccountKeyJson: '{"key":"value"}',
          organizationId: '12345',
          projectId: 'my-project',
        },
      })

      expect(mockEncrypt).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'gcp',
          serviceAccountKeyJson: '{"key":"value"}',
          organizationId: '12345',
          projectId: 'my-project',
        }),
      )
      expect(mockValues).toHaveBeenCalledWith({
        id: 'test-cuid-id',
        integrationId: 'int-1',
        organizationId: 'org-1',
        integrationType: 'gcp',
        encryptedPayload: 'encrypted-data',
      })
      expect(mockOnConflictDoUpdate).toHaveBeenCalledWith({
        target: 'integration_id',
        set: expect.objectContaining({ encryptedPayload: 'encrypted-data' }),
      })
    })
  })

  describe('deleteCredential', () => {
    it('integrationId と organizationId で credential を削除する', async () => {
      const mockWhere = vi.fn().mockResolvedValue(undefined)
      mockDelete.mockReturnValue({ where: mockWhere })

      const { deleteCredential } = await import('./credential-store')
      await deleteCredential('int-1', 'org-1')

      expect(mockDelete).toHaveBeenCalled()
      // where 条件は and(integrationId, organizationId) の 2 条件で構成される
      expect(mockWhere).toHaveBeenCalledTimes(1)
      const condition = mockWhere.mock.calls[0]?.[0]
      expect(condition).toBeDefined()
    })
  })
})
