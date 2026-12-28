import { describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import {
  credentialKeyTypes,
  db,
  identityCredentials,
  identityLocations,
  integrations,
  listAwsConnections,
  locationTypes,
  organizations,
  services,
} from '../index'

/** 全組織を横断する絞り込みと、接続ごとの件数の数え分けは、実 DB でしか確かめられない */

async function setupOrg(name: string) {
  const organizationId = `org-${createId()}`.slice(0, 36)
  const [serviceId, typeId, keyTypeId] = [createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'AWS' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Secrets Manager' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'Access Key' })

  async function addIntegration(type: string, config: Record<string, unknown>, rows: { locations: number; credentials: number }) {
    const integrationId = createId()
    await db.insert(integrations).values({ id: integrationId, organizationId, type, displayName: `${name} ${type}`, config })
    for (let i = 0; i < rows.locations; i++) {
      await db.insert(identityLocations).values({
        id: createId(),
        organizationId,
        integrationId,
        serviceId,
        typeId,
        identifier: `secret-${i}`,
        path: `secret-${i}`,
        // アーカイブ済みの行も、台帳に残っている行として数える
        archivedAt: i === 0 ? new Date() : null,
      })
    }
    for (let i = 0; i < rows.credentials; i++) {
      await db
        .insert(identityCredentials)
        .values({ id: createId(), organizationId, serviceId, keyTypeId, sourceIntegrationId: integrationId })
    }
    return integrationId
  }

  return { organizationId, addIntegration }
}

describe('listAwsConnections', () => {
  it('どの組織の AWS の接続も、取り込んだ行の数とともに返す', async () => {
    const [a, b] = [await setupOrg('itest-a'), await setupOrg('itest-b')]
    const roleArn = 'arn:aws:iam::111111111111:role/seiton'
    const awsA = await a.addIntegration('aws', { roleArn, regions: ['us-east-1'] }, { locations: 2, credentials: 1 })
    const awsB = await b.addIntegration('aws', { roleArn }, { locations: 0, credentials: 3 })
    // AWS 以外の接続と、その接続が取り込んだ行は含めない
    const gcpA = await a.addIntegration('gcp', { projectId: 'p' }, { locations: 4, credentials: 4 })

    const listed = await listAwsConnections()
    const find = (id: string) => listed.find(({ integrationId }) => integrationId === id)

    expect(find(awsA)).toMatchObject({
      organizationId: a.organizationId,
      organizationName: 'itest-a',
      displayName: 'itest-a aws',
      status: 'active',
      roleArn,
      lastScannedAt: null,
      locations: 2,
      credentials: 1,
    })
    expect(find(awsB)).toMatchObject({
      organizationId: b.organizationId,
      organizationName: 'itest-b',
      locations: 0,
      credentials: 3,
    })
    expect(find(gcpA)).toBeUndefined()
  })

  it('ロールの ARN が文字列でない接続は、ARN なしとして返す', async () => {
    const org = await setupOrg('itest-c')
    const broken = await org.addIntegration('aws', { roleArn: { nested: true } }, { locations: 0, credentials: 0 })

    const listed = await listAwsConnections()

    expect(listed.find(({ integrationId }) => integrationId === broken)?.roleArn).toBeNull()
  })
})
