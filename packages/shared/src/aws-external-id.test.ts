import { describe, expect, it } from 'vitest'
import { awsExternalIdForOrganization } from './aws-external-id'

describe('awsExternalIdForOrganization', () => {
  it('組織 ID から外部 ID を導出する', () => {
    expect(awsExternalIdForOrganization('tz4a98xxat96iws9zmbrgj3a')).toBe(
      'seiton-tz4a98xxat96iws9zmbrgj3a',
    )
  })

  it('同じ組織には常に同じ値を返す（信頼ポリシーに書いた値が変わらない）', () => {
    expect(awsExternalIdForOrganization('org-a')).toBe(awsExternalIdForOrganization('org-a'))
  })

  it('組織が違えば値も違う（他組織の外部 ID では AssumeRole できない）', () => {
    expect(awsExternalIdForOrganization('org-a')).not.toBe(awsExternalIdForOrganization('org-b'))
  })

  it('UUID 形式の組織 ID も扱える', () => {
    expect(awsExternalIdForOrganization('3f2b8c1e-7a4d-4e9b-9c0f-1d2e3f4a5b6c')).toBe(
      'seiton-3f2b8c1e-7a4d-4e9b-9c0f-1d2e3f4a5b6c',
    )
  })

  it('空の組織 ID は拒否する（全組織で同じ値になるのを防ぐ）', () => {
    expect(() => awsExternalIdForOrganization('')).toThrow()
  })

  it.each(['org a', 'org\nb', 'org"c', 'org*', '組織'])(
    'AWS が外部 ID に許可しない文字を含む組織 ID %j は拒否する',
    (organizationId) => {
      expect(() => awsExternalIdForOrganization(organizationId)).toThrow()
    },
  )
})
