import { describe, it, expect, vi, beforeEach } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'

const mocks = vi.hoisted(() => ({
  integrationsFindMany: vi.fn(),
  credentialsFindFirst: vi.fn(),
  readCredential: vi.fn(),
  autoActivateForIntegration: vi.fn(),
  syncManagedInventory: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      integrations: { findMany: mocks.integrationsFindMany },
      identityCredentials: { findFirst: mocks.credentialsFindFirst },
    },
  },
  identityCredentials: {},
  autoActivateForIntegration: mocks.autoActivateForIntegration,
  syncManagedInventory: mocks.syncManagedInventory,
  // 実装と同じ判定を使う（gcp / github のみ対象）
  isManagedInventoryTarget: (type: string) => type === 'gcp' || type === 'github',
}))
vi.mock('@seiton/credentials-db/reader', () => ({ readCredential: mocks.readCredential }))

import { backfillManagedInventory } from './backfill-managed-inventory'

const gcpIntegration = {
  id: 'int-gcp',
  organizationId: 'org-1',
  type: 'gcp',
  displayName: 'Google Cloud',
}
const githubIntegration = {
  id: 'int-gh',
  organizationId: 'org-1',
  type: 'github',
  displayName: 'GitHub',
}

function generateTestPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.credentialsFindFirst.mockResolvedValue(undefined)
  mocks.autoActivateForIntegration.mockResolvedValue(null)
  mocks.syncManagedInventory.mockResolvedValue({
    credentialId: 'cred-1',
    locationId: 'loc-1',
    noteId: 'note-1',
    outcome: 'created',
  })
})

describe('backfillManagedInventory', () => {
  it('gcp は private_key_id、github はフィンガープリントを hint として同期する', async () => {
    mocks.integrationsFindMany.mockResolvedValue([gcpIntegration, githubIntegration])
    mocks.readCredential
      .mockResolvedValueOnce({
        type: 'gcp',
        serviceAccountKeyJson: JSON.stringify({
          private_key_id: 'key-id-1',
          client_email: 'a@b',
          private_key: 'x',
        }),
        organizationId: null,
        projectId: 'p1',
      })
      .mockResolvedValueOnce({
        type: 'github',
        appId: '123',
        privateKey: generateTestPrivateKey(),
        installationId: 678,
        method: 'private_key',
      })

    await backfillManagedInventory()

    expect(mocks.syncManagedInventory).toHaveBeenCalledTimes(2)
    expect(mocks.syncManagedInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-gcp',
        identifierHint: 'key-id-1',
        actorType: 'system',
      }),
    )
    expect(mocks.syncManagedInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'int-gh',
        identifierHint: expect.stringMatching(/^fp:[0-9a-f]{8}$/),
      }),
    )
  })

  it('対象外の種別・hint 同期済み・認証情報未設定はスキップする（復号もしない）', async () => {
    mocks.integrationsFindMany.mockResolvedValue([
      { ...gcpIntegration, id: 'int-aws', type: 'aws' },
      { ...gcpIntegration, id: 'int-synced' },
      { ...gcpIntegration, id: 'int-no-cred' },
    ])
    // int-synced は hint まで揃った管理 Credential が既にある
    mocks.credentialsFindFirst
      .mockResolvedValueOnce({ id: 'cred-1', identifierHint: 'key-id-1' })
      .mockResolvedValueOnce(undefined)
    // int-no-cred は認証情報なし
    mocks.readCredential.mockResolvedValueOnce(null)

    await backfillManagedInventory()

    expect(mocks.syncManagedInventory).not.toHaveBeenCalled()
    // 復号は int-no-cred の 1 回のみ（aws は対象外、int-synced は同期済み）
    expect(mocks.readCredential).toHaveBeenCalledTimes(1)
  })

  it('1 件の失敗（復号不能等）で全体を中断しない', async () => {
    mocks.integrationsFindMany.mockResolvedValue([
      { ...gcpIntegration, id: 'int-broken' },
      gcpIntegration,
    ])
    mocks.readCredential
      .mockRejectedValueOnce(new Error('decryption failed'))
      .mockResolvedValueOnce({
        type: 'gcp',
        serviceAccountKeyJson: JSON.stringify({
          private_key_id: 'key-id-2',
          client_email: 'a@b',
          private_key: 'x',
        }),
        organizationId: null,
        projectId: null,
      })

    await expect(backfillManagedInventory()).resolves.toBeUndefined()

    // 壊れた 1 件はスキップされ、残りは同期される
    expect(mocks.syncManagedInventory).toHaveBeenCalledTimes(1)
    expect(mocks.syncManagedInventory).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: 'int-gcp', identifierHint: 'key-id-2' }),
    )
  })
})
