'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Inbox, Package, Plug, LogOut, Users, UserRound, Settings, NotebookText, Menu, X, type LucideIcon,
} from 'lucide-react'
import { isActiveNavPath } from '@/lib/nav'

type NavItem = {
  href: string
  /** 選択中とみなすパス。省略すると href と同じ */
  activePath?: string
  label: string
  icon: LucideIcon
}

type NavGroup = {
  /** 見出し。先頭の主機能のグループには付けない */
  label?: string
  items: NavItem[]
}

// 「管理」を「管理者」としない。member も閲覧や API トークンの発行に使い、
// 「管理者」はロール名と Credential などの管理者を指す言葉として使っているため
const navGroups: NavGroup[] = [
  {
    items: [
      { href: '/inbox', label: 'Task', icon: Inbox },
      { href: '/inventory', label: 'Inventory', icon: Package },
      { href: '/notes', label: 'Notes', icon: NotebookText },
    ],
  },
  {
    label: '組織',
    items: [
      { href: '/teams', label: 'Teams', icon: Users },
      { href: '/users', label: 'Users', icon: UserRound },
    ],
  },
  {
    label: '管理',
    items: [
      { href: '/integrations', label: 'Integrations', icon: Plug },
      { href: '/settings/services', activePath: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

export type DashboardShellProps = {
  email: string
  signOutAction: () => Promise<void>
  /** 公開デモか。デモであることを伝え、ログインがないためサインアウトを出さない */
  isDemo?: boolean
  children: React.ReactNode
}

function DemoBanner() {
  return (
    <p className="shrink-0 border-b border-info-border bg-info-subtle px-4 py-2 text-center text-xs text-info">
      デモ環境です。データは架空のもので、変更は保存されません。実際の認証情報は入力しないでください。
    </p>
  )
}

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const { href, activePath = href, label, icon: Icon } = item
  const active = isActiveNavPath(usePathname(), activePath)

  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
        active ? 'bg-border text-foreground font-medium' : 'text-muted-foreground hover:bg-border'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {label}
    </Link>
  )
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const id = useId()

  return (
    <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {navGroups.map(({ label, items }, index) => {
        const labelId = label ? `${id}-${index}` : undefined
        return (
          <div key={label ?? 'main'} role={label ? 'group' : undefined} aria-labelledby={labelId} className="space-y-1">
            {label && (
              <p id={labelId} className="px-3 text-xs text-muted-foreground">
                {label}
              </p>
            )}
            {items.map((item) => (
              <NavLink key={item.href} item={item} onNavigate={onNavigate} />
            ))}
          </div>
        )
      })}
    </nav>
  )
}

function SignOutButton({ signOutAction }: { signOutAction: () => Promise<void> }) {
  return (
    <form action={signOutAction}>
      <button
        type="submit"
        className="flex items-center gap-3 w-full px-3 py-2 rounded-md text-sm text-gray-500 hover:bg-gray-200 transition-colors"
      >
        <LogOut className="w-4 h-4 shrink-0" />
        サインアウト
      </button>
    </form>
  )
}

export function DashboardShell({ email, signOutAction, isDemo = false, children }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="flex flex-col md:flex-row h-dvh bg-background">
      {/* モバイル: 上部ヘッダー + ハンバーガーメニュー */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 border-b bg-gray-50 shrink-0">
        <h1 className="text-lg font-bold tracking-tight">seiton</h1>
        <button
          onClick={() => setMenuOpen(true)}
          aria-label="メニューを開く"
          className="p-2 -mr-2 rounded-md text-gray-600 hover:bg-gray-200 transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <button
            aria-label="メニューを閉じる"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-black/30 w-full h-full"
          />
          <div className="absolute inset-y-0 right-0 w-64 max-w-[80vw] bg-gray-50 border-l shadow-xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <div className="min-w-0">
                <h1 className="text-base font-bold tracking-tight">seiton</h1>
                <p className="text-xs text-muted-foreground truncate">{email}</p>
              </div>
              <button
                onClick={() => setMenuOpen(false)}
                aria-label="メニューを閉じる"
                className="p-2 -mr-2 rounded-md text-gray-600 hover:bg-gray-200 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <NavLinks onNavigate={() => setMenuOpen(false)} />
            {!isDemo && (
              <div className="px-3 py-4 border-t">
                <SignOutButton signOutAction={signOutAction} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* デスクトップ: 従来のサイドバー */}
      <aside className="hidden md:flex w-56 flex-col border-r bg-gray-50 shrink-0">
        <div className="px-6 py-5 border-b">
          <h1 className="text-lg font-bold tracking-tight">seiton</h1>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">{email}</p>
        </div>
        <NavLinks />
        {!isDemo && (
          <div className="px-3 py-4 border-t">
            <SignOutButton signOutAction={signOutAction} />
          </div>
        )}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {isDemo && <DemoBanner />}
        <main className="flex-1 overflow-auto min-h-0">{children}</main>
      </div>
    </div>
  )
}
