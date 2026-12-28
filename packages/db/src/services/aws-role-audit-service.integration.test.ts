import { describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  identityCredentials,
  identityLocations,
  integrations,
  listAwsConnections,
  locationTypes,
  organizations,
  scanLogs,
  services,
} from '../index'

/** 全組織を横断する絞り込みと、接続ごと・日時ごとの件数の数え分けは、実 DB でしか確かめられない */

const SINCE = new Date('2026-12-29T00:00:00Z')
const BEFORE = new Date('2026-12-28T23:59:59Z')
const AFTER = new Date('2026-12-29T00:00:01Z')
const ROLE = 'arn:aws:iam::111111111111:role/seiton'
const OLD_ROLE = 'arn:aws:iam::222222222222:role/seiton'

type CredentialSeed = { issuerSyncedAt: Date | null; issuerMissingSince?: Date }

async function setupOrg(name: string) {
  const organizationId = `org-${createId()}`.slice(0, 36)
  const [serviceId, typeId, keyTypeId] = [createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'AWS' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Secrets Manager' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'Access Key' })

  async function addIntegration(
    type: string,
    config: Record<string, unknown>,
    rows: { locationsSeenAt?: Date[]; credentials?: CredentialSeed[] } = {},
  ) {
    const integrationId = createId()
    await db.insert(integrations).values({ id: integrationId, organizationId, type, displayName: `${name} ${type}`, config })
    for (const [i, lastSeenAt] of (rows.locationsSeenAt ?? []).entries()) {
      await db.insert(identityLocations).values({
        id: createId(),
        organizationId,
        integrationId,
        serviceId,
        typeId,
        identifier: `secret-${i}`,
        path: `secret-${i}`,
        lastSeenAt,
        // アーカイブ済みの行も、台帳に残っている行として数える
        archivedAt: i === 0 ? new Date() : null,
      })
    }
    for (const seed of rows.credentials ?? []) {
      await db
        .insert(identityCredentials)
        .values({ id: createId(), organizationId, serviceId, keyTypeId, sourceIntegrationId: integrationId, ...seed })
    }
    return integrationId
  }

  async function addAuditLog(log: { resourceId: string; action?: string; resourceType?: string; at: Date; from: unknown; to: unknown }) {
    await db.insert(auditLogs).values({
      id: createId(),
      organizationId,
      actorType: 'system',
      action: log.action ?? 'integration.config_update',
      resourceType: log.resourceType ?? 'integration',
      resourceId: log.resourceId,
      before: { config: log.from },
      after: { config: log.to },
      createdAt: log.at,
    })
  }

  async function addScanLog(integrationId: string, status: string, startedAt: Date) {
    await db.insert(scanLogs).values({ id: createId(), organizationId, integrationId, status, startedAt })
  }

  return { organizationId, addIntegration, addAuditLog, addScanLog }
}

describe('listAwsConnections', () => {
  it('どの組織の AWS の接続も、取り込んだ行の数とともに返す', async () => {
    const [a, b] = [await setupOrg('itest-a'), await setupOrg('itest-b')]
    const awsA = await a.addIntegration('aws', { roleArn: ROLE, regions: ['us-east-1'] }, {
      locationsSeenAt: [BEFORE, SINCE, AFTER],
      credentials: [
        { issuerSyncedAt: AFTER },
        // 見つからなくなった行、基準より前にしか同期していない行、1 度も同期していない行は、確かめていない
        { issuerSyncedAt: AFTER, issuerMissingSince: AFTER },
        { issuerSyncedAt: BEFORE },
        { issuerSyncedAt: null },
      ],
    })
    const awsB = await b.addIntegration('aws', { roleArn: ROLE }, { credentials: [{ issuerSyncedAt: AFTER }] })
    // AWS 以外の接続と、その接続が取り込んだ行は含めない
    const gcpA = await a.addIntegration('gcp', { projectId: 'p' }, { locationsSeenAt: [BEFORE], credentials: [{ issuerSyncedAt: null }] })

    const listed = await listAwsConnections(SINCE)
    const find = (id: string) => listed.find(({ integrationId }) => integrationId === id)

    expect(find(awsA)).toMatchObject({
      organizationId: a.organizationId,
      organizationName: 'itest-a',
      displayName: 'itest-a aws',
      status: 'active',
      roleArn: ROLE,
      roleArnChanges: [],
      lastScannedAt: null,
      lastScanStartedAt: null,
      locations: 3,
      unconfirmedLocations: 1,
      credentials: 4,
      unconfirmedCredentials: 3,
    })
    expect(find(awsB)).toMatchObject({
      organizationId: b.organizationId,
      organizationName: 'itest-b',
      locations: 0,
      unconfirmedLocations: 0,
      credentials: 1,
      unconfirmedCredentials: 0,
    })
    expect(find(gcpA)).toBeUndefined()
  })

  it('ロールの ARN の変更だけを、監査ログから古い順に拾う', async () => {
    const org = await setupOrg('itest-c')
    const aws = await org.addIntegration('aws', { roleArn: ROLE })
    const other = await org.addIntegration('aws', { roleArn: ROLE })
    const first = { resourceId: aws, at: BEFORE, from: { roleArn: OLD_ROLE }, to: { roleArn: 'arn:aws:iam::333333333333:role/x' } }
    const second = { resourceId: aws, at: AFTER, from: { roleArn: 'arn:aws:iam::333333333333:role/x' }, to: { roleArn: ROLE } }
    await org.addAuditLog(second)
    await org.addAuditLog(first)
    // リージョンだけの変更、ほかの操作、ほかの種類のリソースの記録は拾わない
    await org.addAuditLog({ resourceId: aws, at: AFTER, from: { roleArn: ROLE, regions: ['us-east-1'] }, to: { roleArn: ROLE, regions: 'all' } })
    await org.addAuditLog({ resourceId: aws, at: AFTER, action: 'integration.rename', from: { roleArn: OLD_ROLE }, to: { roleArn: ROLE } })
    await org.addAuditLog({ resourceId: aws, at: AFTER, resourceType: 'credential', from: { roleArn: OLD_ROLE }, to: { roleArn: ROLE } })

    const listed = await listAwsConnections(SINCE)
    const find = (id: string) => listed.find(({ integrationId }) => integrationId === id)

    expect(find(aws)?.roleArnChanges).toEqual([
      { at: BEFORE, from: OLD_ROLE },
      { at: AFTER, from: 'arn:aws:iam::333333333333:role/x' },
    ])
    // ほかの接続の変更を混ぜない
    expect(find(other)?.roleArnChanges).toEqual([])
  })

  it('最後に完了したスキャンが始まった日時を返す', async () => {
    const org = await setupOrg('itest-e')
    const aws = await org.addIntegration('aws', { roleArn: ROLE })
    const other = await org.addIntegration('aws', { roleArn: ROLE })
    const neverCompleted = await org.addIntegration('aws', { roleArn: ROLE })
    await org.addScanLog(aws, 'success', BEFORE)
    await org.addScanLog(aws, 'partial', SINCE)
    // 失敗したスキャンと実行中のスキャンは、ロールを確かめたことにならない
    await org.addScanLog(aws, 'failed', AFTER)
    await org.addScanLog(aws, 'running', AFTER)
    await org.addScanLog(other, 'success', BEFORE)
    await org.addScanLog(neverCompleted, 'failed', AFTER)

    const listed = await listAwsConnections(SINCE)
    const startedAt = (id: string) => listed.find(({ integrationId }) => integrationId === id)?.lastScanStartedAt

    expect(startedAt(aws)).toEqual(SINCE)
    expect(startedAt(other)).toEqual(BEFORE)
    expect(startedAt(neverCompleted)).toBeNull()
  })

  it('ロールの ARN が文字列でない接続は、ARN なしとして返す', async () => {
    const org = await setupOrg('itest-d')
    const broken = await org.addIntegration('aws', { roleArn: { nested: true } })

    const listed = await listAwsConnections(SINCE)

    expect(listed.find(({ integrationId }) => integrationId === broken)?.roleArn).toBeNull()
  })
})
