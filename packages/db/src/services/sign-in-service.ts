import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { DEFAULT_NOTE_TEMPLATE, isFreeEmailDomain, type UserRole } from '@seiton/shared'
import { db } from '../index'
import { noteTemplates } from '../schema/note-templates'
import { organizationAllowedDomains } from '../schema/organization-allowed-domains'
import { organizationInvitations } from '../schema/organization-invitations'
import { organizations } from '../schema/organizations'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { decideSignIn, type SignInFacts } from './sign-in-decision'

const NAME_MAX_LENGTH = 100

export type ResolveSignInParams = {
  /** 所有を検証済みのメールアドレス */
  email: string
  name: string | null
  /** デプロイ時に、組織を作れる人として指定されているか */
  canCreateOrganization: boolean
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type SignInResolution = 'existing_user' | 'joined' | 'organization_created' | 'not_allowed'

/** 判定に使う事実を集める。招待は、使う（消す）ところまでここで行う */
async function collectSignInFacts(
  tx: Tx,
  { email, domain, canCreateOrganization }: { email: string; domain: string; canCreateOrganization: boolean },
): Promise<SignInFacts> {
  const existing = await tx.query.users.findFirst({
    where: and(eq(users.email, email), isNull(users.removedAt)),
    columns: { id: true },
  })

  // すでにユーザーがいるなら招待は使わない。
  // 削除できた行だけを使うので、同時に取り消された招待では入れない
  const [invitation] = existing
    ? []
    : await tx
        .delete(organizationInvitations)
        .where(eq(organizationInvitations.email, email.toLowerCase()))
        .returning({ organizationId: organizationInvitations.organizationId, role: organizationInvitations.role })

  const allowed = await tx.query.organizationAllowedDomains.findFirst({
    where: eq(organizationAllowedDomains.domain, domain),
    columns: { organizationId: true },
  })
  const removed =
    allowed &&
    (await tx.query.users.findFirst({
      where: and(
        eq(sql`lower(${users.email})`, email.toLowerCase()),
        eq(users.organizationId, allowed.organizationId),
        isNotNull(users.removedAt),
      ),
      columns: { id: true },
    }))

  return {
    existingUser: existing !== undefined,
    invitation: invitation ?? null,
    allowedOrganizationId: allowed?.organizationId ?? null,
    removedFromAllowedOrganization: removed !== undefined,
    canCreateOrganization,
  }
}

/**
 * ログインした人がどの組織に入るかを決め、初めての人ならユーザーを作る。
 * 上から順に判定する（docs/adr/024-organization-creation-and-joining.md）。判定は decideSignIn が行う
 *
 * 1. すでにユーザーがいる → その組織
 * 2. 招待されている → 招待した組織。ロールは招待で決めたもの
 * 3. メールアドレスのドメインを許可している組織がある → その組織のメンバー。ただし、その組織から外された人は入れない
 * 4. 組織を作れる人に指定されている → 新しい組織を作り、その管理者
 * 5. どれでもない → 入れない
 */
export async function resolveSignIn({
  email,
  name,
  canCreateOrganization,
}: ResolveSignInParams): Promise<SignInResolution> {
  const domain = email.split('@').at(-1)?.toLowerCase()
  if (!domain) return 'not_allowed'

  return db.transaction(async (tx) => {
    const join = async (organizationId: string, role: UserRole, via: 'invitation' | 'allowed_domain' | 'creation') => {
      const id = createId()
      await tx
        .insert(users)
        .values({ id, email, name: (name ?? email).slice(0, NAME_MAX_LENGTH), organizationId, role })
      await createAuditLog(
        {
          organizationId,
          actor: { actorType: 'user', actorId: id },
          action: AUDIT_ACTIONS.USER_JOIN,
          resourceType: RESOURCE_TYPES.USER,
          resourceId: id,
          after: { email, role, via },
        },
        tx,
      )
    }

    const decision = decideSignIn(await collectSignInFacts(tx, { email, domain, canCreateOrganization }))
    switch (decision.type) {
      case 'existing_user':
      case 'not_allowed':
        return decision.type
      case 'join':
        await join(decision.organizationId, decision.role, decision.via)
        return 'joined'
      case 'create_organization': {
        const organizationId = createId()
        await tx.insert(organizations).values({
          id: organizationId,
          name: (isFreeEmailDomain(domain) ? email : domain).slice(0, NAME_MAX_LENGTH),
        })
        // 投入後は通常のテンプレートとして編集・削除できる
        await tx.insert(noteTemplates).values({
          id: createId(),
          organizationId,
          name: DEFAULT_NOTE_TEMPLATE.name,
          body: DEFAULT_NOTE_TEMPLATE.body,
        })
        await join(organizationId, 'admin', 'creation')
        return 'organization_created'
      }
    }
  })
}
