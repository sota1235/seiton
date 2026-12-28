import { describe, expect, it } from 'vitest'
import {
  EXTERNAL_ID_CHECK_MERGED_AT,
  awsAccountIdOfRoleArn,
  findAwsConnectionsToReview,
  parseVerifiedSince,
  type AwsConnection,
} from './aws-role-audit'

const DEPLOYED_AT = new Date('2026-12-29T00:00:00Z')
const BEFORE = new Date('2026-12-28T23:59:59Z')
const AFTER = new Date('2026-12-30T00:00:00Z')
const ROLE_A = 'arn:aws:iam::111111111111:role/seiton'
const ROLE_B = 'arn:aws:iam::222222222222:role/seiton'

let serial = 0
function connection(over: Partial<AwsConnection>): AwsConnection {
  serial += 1
  return {
    integrationId: `integration-${serial}`,
    organizationId: 'org-a',
    organizationName: 'A',
    displayName: 'AWS',
    status: 'active',
    roleArn: ROLE_A,
    roleArnChanges: [],
    createdAt: new Date('2026-01-01T00:00:00Z'),
    lastScannedAt: null,
    lastScanStartedAt: null,
    locations: 0,
    credentials: 0,
    unconfirmedLocations: 0,
    unconfirmedCredentials: 0,
    ...over,
  }
}

describe('parseVerifiedSince', () => {
  const now = new Date('2026-12-31T00:00:00Z')

  it.each([
    ['2026-12-29T00:00:00Z', '2026-12-29T00:00:00.000Z'],
    ['2026-12-29T09:00:00+09:00', '2026-12-29T00:00:00.000Z'],
    [' 2026-12-29T00:00Z ', '2026-12-29T00:00:00.000Z'],
  ])('タイムゾーンつきの日時 %s を受け取る', (value, expected) => {
    expect(parseVerifiedSince(value, now).toISOString()).toBe(expected)
  })

  // new Date() は、どれも別の日時として受け付けてしまう
  it.each([undefined, '', '2026', '12', 'Dec 29', '2026-12-29', '2026-12-29T00:00:00', '2026-13-01T00:00:00Z'])(
    '形の合わない値 %s は断る',
    (value) => {
      expect(() => parseVerifiedSince(value, now)).toThrow(/タイムゾーンつきで指定してください/)
    },
  )

  it('確認を入れる前の日時と、未来の日時は断る', () => {
    const merged = EXTERNAL_ID_CHECK_MERGED_AT
    expect(parseVerifiedSince(merged.toISOString(), now)).toEqual(merged)
    expect(() => parseVerifiedSince(new Date(merged.getTime() - 1000).toISOString(), now)).toThrow(/より前です/)
    expect(parseVerifiedSince(now.toISOString(), now)).toEqual(now)
    expect(() => parseVerifiedSince(new Date(now.getTime() + 1000).toISOString(), now)).toThrow(/未来の日時です/)
  })
})

describe('awsAccountIdOfRoleArn', () => {
  it.each([
    ['arn:aws:iam::123456789012:role/seiton', '123456789012'],
    ['arn:aws-cn:iam::123456789012:role/path/seiton', '123456789012'],
    ['arn:aws:iam::123456789012:user/seiton', null],
    ['arn:aws:iam::12345:role/seiton', null],
    ['', null],
    [null, null],
  ])('%s → %s', (roleArn, expected) => {
    expect(awsAccountIdOfRoleArn(roleArn)).toBe(expected)
  })
})

describe('findAwsConnectionsToReview', () => {
  const idsOf = (found: { integrationId: string }[]) => found.map(({ integrationId }) => integrationId)

  it('デプロイより後にスキャンが完了した接続だけを、確認済みとして除く', () => {
    const never = connection({ lastScannedAt: null })
    const before = connection({ lastScannedAt: BEFORE })
    const atDeploy = connection({ lastScannedAt: DEPLOYED_AT })

    const found = findAwsConnectionsToReview([never, before, atDeploy], DEPLOYED_AT)

    expect(idsOf(found)).toEqual([never.integrationId, before.integrationId])
    expect(found.map(({ reasons }) => reasons)).toEqual([['role_unverified'], ['role_unverified']])
  })

  it('ロールを変更した後にスキャンが完了していなければ、今のロールは確認済みとみなさない', () => {
    // 確かめたのは変更前のロールで、今のロールではない
    const changedAfterScan = connection({ lastScannedAt: DEPLOYED_AT, roleArnChanges: [{ at: AFTER, from: ROLE_B }] })
    const scannedAfterChange = connection({ lastScannedAt: AFTER, roleArnChanges: [{ at: DEPLOYED_AT, from: ROLE_B }] })

    const found = findAwsConnectionsToReview([changedAfterScan, scannedAfterChange], DEPLOYED_AT)

    expect(idsOf(found)).toEqual([changedAfterScan.integrationId])
  })

  it('スキャンの途中でロールを変更した接続は、今のロールを確認済みとみなさない', () => {
    // スキャンは始まるときに設定を読むので、完了したスキャンが確かめたのは変更前のロール
    const scan = { lastScanStartedAt: DEPLOYED_AT, lastScannedAt: new Date('2026-12-29T00:10:00Z') }
    const duringScan = connection({ ...scan, roleArnChanges: [{ at: new Date('2026-12-29T00:05:00Z'), from: ROLE_B }] })
    const beforeScan = connection({ ...scan, roleArnChanges: [{ at: BEFORE, from: ROLE_B }] })

    const found = findAwsConnectionsToReview([duringScan, beforeScan], DEPLOYED_AT)

    expect(idsOf(found)).toEqual([duringScan.integrationId])
  })

  it('ロールを変更した接続は、今のロールが確認済みでも、見つかっていない行が残っていれば出す', () => {
    // ほかの組織のロールから取り込んだあと、自分のロールに変更した接続。行はアーカイブされて残る
    const changed = { lastScannedAt: AFTER, roleArnChanges: [{ at: BEFORE, from: ROLE_B }] }
    const withLocations = connection({ ...changed, locations: 3, unconfirmedLocations: 2 })
    const withCredentials = connection({ ...changed, credentials: 1, unconfirmedCredentials: 1 })
    const allConfirmed = connection({ ...changed, locations: 3, credentials: 1 })
    // ロールを変えていない接続の古い行は、今も確認済みのロールから取り込んだもの
    const neverChanged = connection({ lastScannedAt: AFTER, locations: 3, unconfirmedLocations: 2 })

    const found = findAwsConnectionsToReview([withLocations, withCredentials, allConfirmed, neverChanged], DEPLOYED_AT)

    expect(idsOf(found)).toEqual([withLocations.integrationId, withCredentials.integrationId])
    expect(found[0]?.reasons).toEqual(['rows_from_changed_role'])
    expect(found[0]?.awsAccountIds).toEqual(['111111111111', '222222222222'])
  })

  it('同じ AWS アカウントを登録したことのある、ほかの組織の接続を添える', () => {
    const suspect = connection({ organizationId: 'org-b', roleArn: 'arn:aws:iam::111111111111:role/other-role' })
    // 確認済みの接続も、持ち主を見分ける手がかりになるので添える
    const owner = connection({ organizationId: 'org-a', lastScannedAt: AFTER })
    const sameOrganization = connection({ organizationId: 'org-b', lastScannedAt: AFTER })
    const otherAccount = connection({ organizationId: 'org-c', roleArn: ROLE_B, lastScannedAt: AFTER })

    const found = findAwsConnectionsToReview([suspect, owner, sameOrganization, otherAccount], DEPLOYED_AT)

    expect(idsOf(found)).toEqual([suspect.integrationId])
    expect(found[0]?.sameAccountInOtherOrganizations).toEqual([
      { connection: owner, awsAccountIds: ['111111111111'], verified: true },
    ])
  })

  it('変更前のロールのアカウントでも、ほかの組織の接続と突き合わせる', () => {
    // 自分のロールに変更した後も、変更前に登録していたアカウントの持ち主が分かること
    const suspect = connection({
      organizationId: 'org-b',
      roleArn: ROLE_B,
      roleArnChanges: [{ at: BEFORE, from: ROLE_A }],
      lastScannedAt: AFTER,
      locations: 1,
      unconfirmedLocations: 1,
    })
    // 確認済みのロールから、ほかの組織のアカウントに変更した接続は、確認済みとして添えない
    const switched = connection({
      organizationId: 'org-c',
      roleArn: ROLE_A,
      roleArnChanges: [{ at: AFTER, from: ROLE_B }],
      lastScannedAt: DEPLOYED_AT,
    })
    const owner = connection({ organizationId: 'org-a', roleArn: ROLE_A })

    const found = findAwsConnectionsToReview([suspect, switched, owner], DEPLOYED_AT)
    const listed = found.find(({ integrationId }) => integrationId === suspect.integrationId)

    expect(listed?.sameAccountInOtherOrganizations).toEqual([
      { connection: switched, awsAccountIds: ['111111111111', '222222222222'], verified: false },
      { connection: owner, awsAccountIds: ['111111111111'], verified: false },
    ])
  })

  it('ARN からアカウントを読み取れない接続どうしは、同じアカウントとみなさない', () => {
    const broken = connection({ organizationId: 'org-b', roleArn: null })
    const alsoBroken = connection({ organizationId: 'org-c', roleArn: 'not-an-arn' })

    const found = findAwsConnectionsToReview([broken, alsoBroken], DEPLOYED_AT)

    expect(found.map((item) => [item.awsAccountIds, item.sameAccountInOtherOrganizations])).toEqual([
      [[], []],
      [[], []],
    ])
  })
})
