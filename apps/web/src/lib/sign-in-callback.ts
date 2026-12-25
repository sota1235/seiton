import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { DEFAULT_NOTE_TEMPLATE } from '@seiton/shared'
import { db, organizations, users, noteTemplates } from '@seiton/db'
import { ACCOUNT_DEACTIVATED_ERROR, WORKSPACE_ACCOUNT_REQUIRED_ERROR } from './login-error'

/**
 * Google OAuth の profile（検証済みの ID トークンのクレーム）のうち、サインイン判定に使うフィールド。
 * next-auth の Profile 型は provider 非依存でこれらを持たないため、必要な部分だけを明示的に型付けする。
 */
export type GoogleProfileFields = {
  email_verified?: boolean
  /**
   * 利用者が属する Google Workspace / Cloud Identity の組織のドメイン。
   * 個人の Google アカウント（gmail.com など）には含まれない
   */
  hd?: string
}

export type SignInCallbackArgs = {
  user: { email?: string | null; name?: string | null }
  account?: { provider?: string } | null
  profile?: GoogleProfileFields
}

/**
 * 個人の Google アカウントを拒否したときのリダイレクト先。
 * ログイン画面が error クエリのコードから文言を引いて表示する（login-error.ts）
 */
export const WORKSPACE_ACCOUNT_REQUIRED_REDIRECT = `/login?error=${WORKSPACE_ACCOUNT_REQUIRED_ERROR}`

/** 無効化されたユーザーを拒否したときのリダイレクト先 */
export const ACCOUNT_DEACTIVATED_REDIRECT = `/login?error=${ACCOUNT_DEACTIVATED_ERROR}`

/** organizations.domain / organizations.name の上限（DB のカラム長と同じ） */
const ORGANIZATION_DOMAIN_MAX_LENGTH = 253
const ORGANIZATION_NAME_MAX_LENGTH = 100

/**
 * ID トークンの hd クレームから、テナントの識別子にするドメインを取り出す。
 * hd が無い（＝個人の Google アカウント）場合は null
 */
function workspaceDomain(profile: GoogleProfileFields | undefined): string | null {
  const hd = typeof profile?.hd === 'string' ? profile.hd.trim().toLowerCase() : ''
  if (hd.length === 0 || hd.length > ORGANIZATION_DOMAIN_MAX_LENGTH) return null
  return hd
}

/**
 * サインイン時のコールバック。
 *
 * seiton は **Google Workspace の組織**をテナントの単位とし、ID トークンの hd クレーム
 * （利用者が属する Workspace 組織のドメイン）で所属する組織を決める。対応する組織が
 * 無ければ組織ごと作成して role: 'admin' を与える。
 *
 * メールアドレスのドメインでは判定しない。同じドメインのアドレスを持っていても、
 * 同じ管理下にあるとは限らないため:
 * - gmail.com などの個人アカウントは、互いに無関係な利用者が同じドメインを共有する
 * - 会社のアドレスで作った個人の Google アカウントは、その会社の Workspace 管理者の
 *   管理下に無い（退職後も本人が使い続けられる）
 * hd は Google が「その Workspace 組織の管理下にあるアカウント」にだけ付けるため、
 * 同じ hd の利用者だけを同じテナントに入れてよい。hd の無いアカウントは受け入れない。
 *
 * 管理者が無効化したユーザーは、Google の認証を通っていても受け入れない
 * （行は残っているため、新しいユーザーとして登録し直されることもない）。
 *
 * @returns true: サインインを許可 / false: 拒否 / 文字列: 拒否して、その URL へリダイレクト
 */
export async function handleSignIn({
  user,
  account,
  profile,
}: SignInCallbackArgs): Promise<boolean | string> {
  if (account?.provider !== 'google' || !user.email) return false

  // Google 側でメールアドレスの所有が検証されていない場合は拒否する。
  // これを信頼すると、未検証のアドレスで既存ユーザーになりすませてしまう。
  if (profile?.email_verified !== true) return false

  const email = user.email
  if (!email.split('@')[1]) return false

  // 個人の Google アカウントは受け入れない。理由が分かるようログイン画面で案内する
  const domain = workspaceDomain(profile)
  if (!domain) return WORKSPACE_ACCOUNT_REQUIRED_REDIRECT

  let deactivated = false
  try {
    await db.transaction(async (tx) => {
      // 登録済みの利用者は所属を変えない（組織も作らない）。先に組織を upsert すると、
      // 管理者のいない空の組織ができ、後から来た最初の利用者が member になってしまう
      const existing = await tx.query.users.findFirst({
        where: eq(users.email, email),
      })
      if (existing) {
        deactivated = Boolean(existing.deactivatedAt)
        return
      }

      // Workspace 組織のドメイン（hd）で組織を upsert する
      let org = await tx.query.organizations.findFirst({
        where: eq(organizations.domain, domain),
      })

      let isNewOrg = false
      if (!org) {
        const [inserted] = await tx
          .insert(organizations)
          .values({
            id: createId(),
            // 組織名の初期値はドメインにする（name の方がカラムが短いため切り詰める）
            name: domain.slice(0, ORGANIZATION_NAME_MAX_LENGTH),
            domain,
          })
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

      await tx.insert(users).values({
        id: createId(),
        organizationId: org.id,
        email,
        name: user.name ?? email,
        role: isNewOrg ? 'admin' : 'member',
      })
    })
  } catch {
    return false
  }

  // 理由が分かるようログイン画面で案内する
  if (deactivated) return ACCOUNT_DEACTIVATED_REDIRECT

  return true
}
