import { expect, it } from 'vitest'
import { decideSignIn, type SignInFacts } from '../../packages/db/src/services/sign-in-decision'
import { runLeanModel } from './lean-model'

const BOOLEANS = [true, false]
const ORGANIZATIONS = ['org-a', 'org-b']

// 判定は組織 ID の中身を見ないので、2 つの組織があれば入力の種類を網羅できる
const ALL_FACTS: SignInFacts[] = BOOLEANS.flatMap((existingUser) =>
  [
    null,
    ...ORGANIZATIONS.flatMap((organizationId) =>
      (['admin', 'member'] as const).map((role) => ({ organizationId, role })),
    ),
  ].flatMap((invitation) =>
    [null, ...ORGANIZATIONS].flatMap((allowedOrganizationId) =>
      BOOLEANS.flatMap((removedFromAllowedOrganization) =>
        BOOLEANS.map((canCreateOrganization) => ({
          existingUser,
          invitation,
          allowedOrganizationId,
          removedFromAllowedOrganization,
          canCreateOrganization,
        })),
      ),
    ),
  ),
)

it('ログイン時の組織の判定は、すべての組み合わせで Lean のモデルと一致する', () => {
  expect(ALL_FACTS).toHaveLength(120)

  const expected = runLeanModel('sign-in', ALL_FACTS)
  ALL_FACTS.forEach((facts, i) => {
    expect(decideSignIn(facts), JSON.stringify(facts)).toEqual(expected[i])
  })
})
