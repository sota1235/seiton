import { eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { DEFAULT_NOTE_TEMPLATE, isFreeEmailDomain } from '@seiton/shared'
import { db } from '../index'
import { noteTemplates } from '../schema/note-templates'
import { organizationAllowedDomains } from '../schema/organization-allowed-domains'
import { organizations } from '../schema/organizations'
import { users } from '../schema/users'

const NAME_MAX_LENGTH = 100

export type ResolveSignInParams = {
  /** 所有を検証済みのメールアドレス */
  email: string
  name: string | null
  /** デプロイ時に、組織を作れる人として指定されているか */
  canCreateOrganization: boolean
}

export type SignInResolution = 'existing_user' | 'joined' | 'organization_created' | 'not_allowed'

/**
 * ログインした人がどの組織に入るかを決め、初めての人ならユーザーを作る。
 * 上から順に判定する（docs/adr/024-organization-creation-and-joining.md）
 *
 * 1. すでにユーザーがいる → その組織
 * 2. メールアドレスのドメインを許可している組織がある → その組織のメンバー
 * 3. 組織を作れる人に指定されている → 新しい組織を作り、その管理者
 * 4. どれでもない → 入れない
 */
export async function resolveSignIn({
  email,
  name,
  canCreateOrganization,
}: ResolveSignInParams): Promise<SignInResolution> {
  const domain = email.split('@').at(-1)?.toLowerCase()
  if (!domain) return 'not_allowed'

  return db.transaction(async (tx) => {
    const existing = await tx.query.users.findFirst({ where: eq(users.email, email), columns: { id: true } })
    if (existing) return 'existing_user'

    const user = { id: createId(), email, name: (name ?? email).slice(0, NAME_MAX_LENGTH) }

    const allowed = await tx.query.organizationAllowedDomains.findFirst({
      where: eq(organizationAllowedDomains.domain, domain),
      columns: { organizationId: true },
    })
    if (allowed) {
      await tx.insert(users).values({ ...user, organizationId: allowed.organizationId, role: 'member' })
      return 'joined'
    }

    if (!canCreateOrganization) return 'not_allowed'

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
    await tx.insert(users).values({ ...user, organizationId, role: 'admin' })
    return 'organization_created'
  })
}
