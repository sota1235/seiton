import type { UserRole } from '@seiton/shared'

/**
 * ログインした人をどの組織に入れるかの判定に使う事実。DB などから集める。
 *
 * この判定は formal/Seiton/SignIn.lean に同じものがあり、性質を証明している。
 * 変えるときは両方を直す（docs/guides/formal-verification.md）
 */
export type SignInFacts = {
  /** すでに、外されていないユーザーがいる */
  existingUser: boolean
  invitation: { organizationId: string; role: UserRole } | null
  /** メールアドレスのドメインを許可している組織 */
  allowedOrganizationId: string | null
  /** ドメインを許可している組織から、外されたことがある */
  removedFromAllowedOrganization: boolean
  canCreateOrganization: boolean
}

export type SignInDecision =
  | { type: 'existing_user' }
  | { type: 'join'; organizationId: string; role: UserRole; via: 'invitation' | 'allowed_domain' }
  | { type: 'create_organization' }
  | { type: 'not_allowed' }

/** 上から順に判定する（docs/adr/024-organization-creation-and-joining.md） */
export function decideSignIn(facts: SignInFacts): SignInDecision {
  if (facts.existingUser) return { type: 'existing_user' }
  if (facts.invitation) {
    const { organizationId, role } = facts.invitation
    return { type: 'join', organizationId, role, via: 'invitation' }
  }
  // 外した人がドメインの許可だけで戻れないようにする。戻すには招待が要る
  if (facts.allowedOrganizationId !== null && !facts.removedFromAllowedOrganization) {
    return { type: 'join', organizationId: facts.allowedOrganizationId, role: 'member', via: 'allowed_domain' }
  }
  return facts.canCreateOrganization ? { type: 'create_organization' } : { type: 'not_allowed' }
}
