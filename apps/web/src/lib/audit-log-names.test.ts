import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  /** テーブル名ごとの結果 */
  rows: {} as Record<string, unknown[]>,
  from: vi.fn(),
  where: vi.fn(),
}))

vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...conditions: unknown[]) => conditions,
  eq: (column: string, value: unknown) => ({ column, value }),
  inArray: (column: string, values: unknown[]) => ({ column, values }),
}))
vi.mock('@seiton/db', () => {
  const table = (name: string) => ({
    table: name, id: `${name}.id`, name: `${name}.name`, organizationId: `${name}.organizationId`,
  })
  return {
    db: {
      select: () => ({
        from: ({ table: name }: { table: string }) => {
          mocks.from(name)
          const query = {
            innerJoin: () => query,
            where: (conditions: unknown[]) => {
              mocks.where(name, conditions)
              return Promise.resolve(mocks.rows[name] ?? [])
            },
          }
          return query
        },
      }),
    },
    users: table('users'),
    teams: table('teams'),
    services: table('services'),
    credentialKeyTypes: table('credentialKeyTypes'),
    locationTypes: table('locationTypes'),
    identityLocations: table('identityLocations'),
    identityCredentials: table('identityCredentials'),
    integrations: table('integrations'),
    apiTokens: table('apiTokens'),
  }
})

import { withAuditLogNames } from './audit-log-names'

describe('withAuditLogNames', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.rows = {}
  })

  it('操作した人と、参照している ID の名前を付ける', async () => {
    mocks.rows = {
      users: [{ id: 'user-1', name: '山田太郎' }, { id: 'user-2', name: '鈴木花子' }],
      identityCredentials: [
        { id: 'cred-1', name: null, serviceName: 'Datadog', keyTypeName: 'API Key' },
        { id: 'cred-2', name: '本番キー', serviceName: 'Datadog', keyTypeName: 'API Key' },
      ],
      identityLocations: [
        { id: 'loc-1', name: '本番デプロイ用', identifier: 'AWS_KEY' },
        { id: 'loc-2', name: null, identifier: 'NPM_TOKEN' },
      ],
    }

    const logs = await withAuditLogNames('org-1', [
      { id: 'a', actorId: 'user-1', apiTokenId: null, before: null, after: { userId: 'user-2' } },
      { id: 'b', actorId: null, apiTokenId: null, before: null, after: { credentialIds: ['cred-1', 'cred-2', 'gone'] } },
      { id: 'c', actorId: null, apiTokenId: null, before: null, after: { locationId: 'loc-1' } },
      { id: 'd', actorId: null, apiTokenId: null, before: null, after: { locationId: 'loc-2' } },
    ])

    expect(logs[0]).toMatchObject({ id: 'a', actorName: '山田太郎', references: { 'user-2': '鈴木花子' } })
    expect(logs[1]).toMatchObject({ id: 'b', actorName: null })
    expect(logs[1]!.references).toEqual({ 'cred-1': 'Datadog / API Key', 'cred-2': '本番キー' })
    expect(logs[2]!.references).toEqual({ 'loc-1': '本番デプロイ用' })
    expect(logs[3]!.references).toEqual({ 'loc-2': 'NPM_TOKEN' })
    expect(logs[0]).not.toHaveProperty('apiTokenId')
  })

  it('どの種類の名前も、自組織の行だけから引く', async () => {
    await withAuditLogNames('org-1', [
      {
        actorId: 'user-1',
        after: {
          serviceId: 's', keyTypeId: 'k', typeId: 't', ownerTeamId: 'team', locationId: 'l',
          credentialIds: ['c'], managedIntegrationId: 'i',
        },
      },
    ])

    expect(mocks.where).toHaveBeenCalledTimes(8)
    for (const [name, conditions] of mocks.where.mock.calls) {
      // キータイプ・ロケーションタイプは組織の列を持たないため、サービス経由で絞る
      const owner = ['credentialKeyTypes', 'locationTypes'].includes(name) ? 'services' : name
      expect(conditions).toContainEqual({ column: `${owner}.organizationId`, value: 'org-1' })
    }
  })

  it('参照がなければ問い合わせない', async () => {
    await withAuditLogNames('org-1', [{ actorId: null, before: null, after: { name: 'x' } }])
    expect(mocks.from).not.toHaveBeenCalled()
  })
})
