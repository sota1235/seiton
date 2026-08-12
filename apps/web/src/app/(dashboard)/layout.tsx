import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getPermissions } from '@seiton/shared'
import { auth, signOut } from '@/lib/auth'
import { PermissionProvider } from '@/components/auth/permission-provider'
import { Inbox, Package, Plug, LogOut, Users, UserRound, Settings, NotebookText } from 'lucide-react'

const navItems = [
  { href: '/inbox', label: 'Task', icon: Inbox },
  { href: '/inventory', label: 'Inventory', icon: Package },
  { href: '/notes', label: 'Notes', icon: NotebookText },
  { href: '/teams', label: 'Teams', icon: Users },
  { href: '/users', label: 'Users', icon: UserRound },
  { href: '/integrations', label: 'Integrations', icon: Plug },
  { href: '/settings/services', label: 'Settings', icon: Settings },
]

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const role = session.user.role ?? ('member' as const)
  const permissions = getPermissions(role)

  return (
    <PermissionProvider role={role} permissions={permissions}>
    <div className="flex h-screen bg-background">
      <aside className="w-56 flex flex-col border-r bg-gray-50 shrink-0">
        <div className="px-6 py-5 border-b">
          <h1 className="text-lg font-bold tracking-tight">seiton</h1>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {session.user.email}
          </p>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-3 px-3 py-2 rounded-md text-sm text-gray-700 hover:bg-gray-200 transition-colors"
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </Link>
          ))}
        </nav>

        <div className="px-3 py-4 border-t">
          <form
            action={async () => {
              'use server'
              await signOut({ redirectTo: '/login' })
            }}
          >
            <button
              type="submit"
              className="flex items-center gap-3 w-full px-3 py-2 rounded-md text-sm text-gray-500 hover:bg-gray-200 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              サインアウト
            </button>
          </form>
        </div>
      </aside>

      <main className="flex-1 overflow-auto">{children}</main>
    </div>
    </PermissionProvider>
  )
}
