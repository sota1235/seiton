import { redirect } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { db, organizations, users } from '@seiton/db'
import { auth } from '@/lib/auth'
import { cliAuthorizeQuerySchema, cliIapServiceAccount } from '@/lib/cli-auth'
import { CliAuthorizeForm } from './cli-authorize-form'

/** `seiton auth login` が開く承認画面（docs/specs/spec-cli.md §5.4） */
export default async function CliAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const query = cliAuthorizeQuerySchema.safeParse(await searchParams)
  const { id: userId, organizationId } = session.user
  const [user, organization] = await Promise.all([
    db.query.users.findFirst({
      where: and(eq(users.id, userId), eq(users.organizationId, organizationId)),
      columns: { email: true },
    }),
    db.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
      columns: { name: true },
    }),
  ])

  return (
    <main className="min-h-screen flex items-center justify-center bg-muted p-4">
      <div className="w-full max-w-md bg-background border rounded-lg shadow-sm p-6">
        <h1 className="text-lg font-semibold text-foreground mb-2">CLI のログインを承認</h1>
        {!user || !organization ? (
          <p className="text-sm text-muted-foreground">
            ログイン情報が古くなっています。seiton からサインアウトし、ログインし直してから、ターミナルで{' '}
            <code>seiton auth login</code> をもう一度実行してください。
          </p>
        ) : query.success ? (
          <CliAuthorizeForm
            email={user.email}
            organizationName={organization.name}
            port={query.data.port}
            state={query.data.state}
            codeChallenge={query.data.code_challenge}
            iapServiceAccount={cliIapServiceAccount()}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            このリンクは正しくないか、CLI のバージョンが古い可能性があります。CLI を最新版に更新してから、ターミナルで{' '}
            <code>seiton auth login</code> をもう一度実行してください。
          </p>
        )}
      </div>
    </main>
  )
}
