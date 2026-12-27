import { describe, expect, it } from 'vitest'
import { awsExternalIdForOrganization } from './aws-external-id'

describe('awsExternalIdForOrganization', () => {
  it('組織 ID をそのまま使う', () => {
    expect(awsExternalIdForOrganization('org-a')).toBe('org-a')
  })

  it('組織 ID が空の場合はエラーにする', () => {
    expect(() => awsExternalIdForOrganization('')).toThrow('organizationId is required')
  })
})
