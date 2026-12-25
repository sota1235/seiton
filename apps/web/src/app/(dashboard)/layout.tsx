import { redirect } from 'next/navigation'
import { getPermissions } from '@seiton/shared'
import { auth, signOut } from '@/lib/auth'
import { SESSION_CHECK_UNAVAILABLE, SESSION_CHECK_UNAVAILABLE_MESSAGE } from '@/lib/session-error'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { DashboardShell } from '@/components/dashboard-shell'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()

  // DB と照らし合わせられなかったセッション（session-token.ts）。通常は proxy が先に 503 を
  // 返すためここには来ないが、proxy の確認の直後に DB へ届かなくなった場合に通る。
  // Cookie は有効なままで、サインインし直しても解決しないため、ログイン画面へは送らない
  if (session?.error === SESSION_CHECK_UNAVAILABLE) {
    return (
      <main className="flex min-h-screen items-center justify-center p-8">
        <p role="alert" className="text-sm text-muted-foreground">
          {SESSION_CHECK_UNAVAILABLE_MESSAGE}
        </p>
      </main>
    )
  }

  if (!session?.user?.id) redirect('/login')

  const role = session.user.role ?? ('member' as const)
  const permissions = getPermissions(role)

  async function handleSignOut() {
    'use server'
    await signOut({ redirectTo: '/login' })
  }

  return (
    <PermissionProvider role={role} permissions={permissions}>
      <DashboardShell email={session.user.email ?? ''} signOutAction={handleSignOut}>
        {children}
      </DashboardShell>
    </PermissionProvider>
  )
}
