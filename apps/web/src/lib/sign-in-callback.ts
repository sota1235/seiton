import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { DEFAULT_NOTE_TEMPLATE } from '@seiton/shared'
import { db, organizations, users, noteTemplates } from '@seiton/db'

/**
 * Google OAuth の profile のうち、サインイン判定に使うフィールド。
 * next-auth の Profile 型は provider 非依存で email_verified を持たないため、
 * 必要な部分だけを明示的に型付けする。
 */
export type GoogleProfileFields = {
  email_verified?: boolean
}

export type SignInCallbackArgs = {
  user: { email?: string | null; name?: string | null }
  account?: { provider?: string } | null
  profile?: GoogleProfileFields
}

/**
 * サインイン時のコールバック。
 *
 * seiton はメールアドレスのドメインを組織（テナント）の識別子として使い、
 * ドメインに対応する組織が無ければ組織ごと作成して role: 'admin' を与える。
 * そのためメールアドレスの所有が検証されていることが前提になる。
 * Google が email_verified: true を返さないアカウントは受け入れない。
 */
export async function handleSignIn({
  user,
  account,
  profile,
}: SignInCallbackArgs): Promise<boolean> {
  if (account?.provider !== 'google' || !user.email) return false

  // Google 側でメールアドレスの所有が検証されていない場合は拒否する。
  // これを信頼すると、未検証のアドレスで既存組織のメンバーになれてしまう。
  if (profile?.email_verified !== true) return false

  const email = user.email
  const domain = email.split('@')[1]
  if (!domain) return false

  try {
    await db.transaction(async (tx) => {
      // Upsert organization by Google domain
      let org = await tx.query.organizations.findFirst({
        where: eq(organizations.domain, domain),
      })

      let isNewOrg = false
      if (!org) {
        const [inserted] = await tx
          .insert(organizations)
          .values({ id: createId(), name: domain, domain })
          .returning()
        if (!inserted) throw new Error('Failed to create organization')
        org = inserted
        isNewOrg = true

        // 新規組織にはデフォルトのメモテンプレートを初期データとして投入する
        // （投入後は通常のテンプレートとして編集・削除可能）
        await tx.insert(noteTemplates).values({
          id: createId(),
          organizationId: org.id,
          name: DEFAULT_NOTE_TEMPLATE.name,
          body: DEFAULT_NOTE_TEMPLATE.body,
        })
      }

      // Upsert user
      const existing = await tx.query.users.findFirst({
        where: eq(users.email, email),
      })

      if (!existing) {
        await tx.insert(users).values({
          id: createId(),
          organizationId: org.id,
          email,
          name: user.name ?? email,
          role: isNewOrg ? 'admin' : 'member',
        })
      }
    })
  } catch {
    return false
  }

  return true
}
