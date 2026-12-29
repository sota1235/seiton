import { redirect } from 'next/navigation'
import { getPermissions } from '@seiton/shared'
import { auth, signOut } from '@/lib/auth'
import { isDemoMode } from '@/lib/demo-mode'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { DashboardShell } from '@/components/dashboard-shell'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const role = session.user.role ?? ('member' as const)
  const permissions = getPermissions(role)

  async function handleSignOut() {
    'use server'
    await signOut({ redirectTo: '/login' })
  }

  return (
    <PermissionProvider role={role} permissions={permissions}>
      <DashboardShell email={session.user.email ?? ''} signOutAction={handleSignOut} isDemo={isDemoMode()}>
        {children}
      </DashboardShell>
    </PermissionProvider>
  )
}
