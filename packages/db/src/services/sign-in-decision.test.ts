import { describe, expect, it } from 'vitest'
import { decideSignIn, type SignInFacts } from './sign-in-decision'

const NOTHING: SignInFacts = {
  existingUser: false,
  invitation: null,
  allowedOrganizationId: null,
  removedFromAllowedOrganization: false,
  canCreateOrganization: false,
}
const invitation = { organizationId: 'org-invited', role: 'admin' } as const

describe('decideSignIn', () => {
  it('すでにユーザーがいれば、ほかの条件より優先する', () => {
    expect(
      decideSignIn({ ...NOTHING, existingUser: true, invitation, allowedOrganizationId: 'org', canCreateOrganization: true }),
    ).toEqual({ type: 'existing_user' })
  })

  it('招待は許可ドメインより優先し、招待のロールで入る。外された人も招待があれば戻れる', () => {
    expect(
      decideSignIn({ ...NOTHING, invitation, allowedOrganizationId: 'org', removedFromAllowedOrganization: true }),
    ).toEqual({ type: 'join', organizationId: 'org-invited', role: 'admin', via: 'invitation' })
  })

  it('許可ドメインでは、組織を作れる人でもメンバーとして入る', () => {
    expect(decideSignIn({ ...NOTHING, allowedOrganizationId: 'org', canCreateOrganization: true })).toEqual({
      type: 'join',
      organizationId: 'org',
      role: 'member',
      via: 'allowed_domain',
    })
  })

  it('外された人は、許可ドメインだけでは戻れない', () => {
    expect(
      decideSignIn({ ...NOTHING, allowedOrganizationId: 'org', removedFromAllowedOrganization: true }),
    ).toEqual({ type: 'not_allowed' })
  })

  it('入れる組織がなければ、組織を作れる人だけが新しく作る', () => {
    expect(decideSignIn({ ...NOTHING, canCreateOrganization: true })).toEqual({ type: 'create_organization' })
    expect(decideSignIn(NOTHING)).toEqual({ type: 'not_allowed' })
  })
})
