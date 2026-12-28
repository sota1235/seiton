import { describe, expect, it } from 'vitest'
import { awsAccountIdOfRoleArn, findUnverifiedAwsConnections, type AwsConnection } from './aws-role-audit'

const DEPLOYED_AT = new Date('2026-12-28T12:00:00Z')
const BEFORE = new Date('2026-12-28T11:59:59Z')

let serial = 0
function connection(over: Partial<AwsConnection>): AwsConnection {
  serial += 1
  return {
    integrationId: `integration-${serial}`,
    organizationId: 'org-a',
    organizationName: 'A',
    displayName: 'AWS',
    status: 'active',
    roleArn: 'arn:aws:iam::111111111111:role/seiton',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    lastScannedAt: null,
    locations: 0,
    credentials: 0,
    ...over,
  }
}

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

describe('findUnverifiedAwsConnections', () => {
  it('デプロイより後にスキャンが完了した接続だけを、確認済みとして除く', () => {
    const never = connection({ lastScannedAt: null })
    const before = connection({ lastScannedAt: BEFORE })
    const atDeploy = connection({ lastScannedAt: DEPLOYED_AT })

    const unverified = findUnverifiedAwsConnections([never, before, atDeploy], DEPLOYED_AT)

    expect(unverified.map(({ integrationId }) => integrationId)).toEqual([never.integrationId, before.integrationId])
  })

  it('同じ AWS アカウントを登録している、ほかの組織の接続を添える', () => {
    const suspect = connection({ organizationId: 'org-b', roleArn: 'arn:aws:iam::111111111111:role/other-role' })
    // 確認済みの接続も、持ち主を見分ける手がかりになるので添える
    const owner = connection({ organizationId: 'org-a', lastScannedAt: DEPLOYED_AT })
    const sameOrganization = connection({ organizationId: 'org-b' })
    const otherAccount = connection({ organizationId: 'org-c', roleArn: 'arn:aws:iam::222222222222:role/seiton' })

    const [found] = findUnverifiedAwsConnections([suspect, owner, sameOrganization, otherAccount], DEPLOYED_AT)

    expect(found).toMatchObject({ integrationId: suspect.integrationId, awsAccountId: '111111111111' })
    expect(found?.sameAccountInOtherOrganizations).toEqual([owner])
  })

  it('ARN からアカウントを読み取れない接続どうしは、同じアカウントとみなさない', () => {
    const broken = connection({ organizationId: 'org-b', roleArn: null })
    const alsoBroken = connection({ organizationId: 'org-c', roleArn: 'not-an-arn' })

    const found = findUnverifiedAwsConnections([broken, alsoBroken], DEPLOYED_AT)

    expect(found.map((item) => [item.awsAccountId, item.sameAccountInOtherOrganizations])).toEqual([
      [null, []],
      [null, []],
    ])
  })
})
